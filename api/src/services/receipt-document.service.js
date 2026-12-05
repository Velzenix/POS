'use strict';

// Receipt files are generated from the current tenant's sale. Never accept a
// caller-supplied file URL or filesystem path for a customer document.
// The logo may live where the PDF builder cannot open it by path (another
// drive, app-data folder). Resolve it to a real local file, else fetch it
// from this app's own /uploads route into a temp file.
async function withLocalLogo(branch) {
  try {
    const raw = branch && typeof branch.logo === 'string' ? branch.logo.trim() : '';
    if (!raw || raw === 'store.png' || !/^[\\/]?uploads[\\/]/i.test(raw)) return branch;
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const http = require('http');
    const rel = raw.replace(/^[\\/]+/, '').replace(/\\/g, '/');
    const base = rel.replace(/^uploads\//i, '');
    const plain = branch.toObject ? branch.toObject() : branch;
    const direct = path.join(require('../utils/uploads-path'), base);
    if (fs.existsSync(direct)) return Object.assign({}, plain, { logo: direct });
    const tmp = path.join(os.tmpdir(), 'velzenix-logo-' + path.basename(base));
    if (!fs.existsSync(tmp)) {
      const ports = [process.env.PORT, 5555, 5000].filter(Boolean);
      for (const port of ports) {
        const ok = await new Promise((resolve) => {
          const req = http.get({ host: '127.0.0.1', port, path: '/' + rel, timeout: 4000 }, (res) => {
            const type = String(res.headers['content-type'] || '');
            if (res.statusCode !== 200 || !type.startsWith('image/')) {
              res.resume();
              return resolve(false);
            }
            const out = fs.createWriteStream(tmp);
            res.pipe(out);
            out.on('finish', () => resolve(true));
            out.on('error', () => resolve(false));
          });
          req.on('error', () => resolve(false));
          req.on('timeout', () => { req.destroy(); resolve(false); });
        });
        if (ok) break;
      }
    }
    try { fs.appendFileSync(require('os').devNull, new Date().toISOString() + ' LOGOSRC tmp=' + tmp + ' exists=' + fs.existsSync(tmp) + '\n'); } catch (x) {}
    if (fs.existsSync(tmp)) return Object.assign({}, plain, { logo: tmp });
  } catch (e) {}
  return branch;
}
async function prepare(saleId, branchId) {
  const sales = require('./sale.service');
  const sale = await sales.getSaleForPdf(saleId);
  const saleBranch = sale && (sale.branch_id || sale.branch || sale.branchId);
  if (!sale || String(saleBranch?._id || saleBranch) !== String(branchId)) {
    throw new Error('Receipt not found in this outlet.');
  }
  const branch = await withLocalLogo(await sales.getBranchById(branchId));
  const { PassThrough } = require('stream');
  const sink = new PassThrough();
  sink.setHeader = () => {};
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    sink.on('data', (chunk) => chunks.push(chunk));
    sink.on('end', resolve);
    sink.on('error', reject);
  });
  require('../utils/pdfGenerator').generateInvoicePDF({
    data: sale,
    branch,
    res: sink,
    config: {
      title: 'Sales Invoice.',
      idField: 'sales_id',
      itemsField: 'items',
      customerField: 'customer',
      dateField: 'date',
    },
  });
  await done;
  const buffer = Buffer.concat(chunks);
  const filename = `invoice-${String(sale.sales_id || 'receipt').replace(/[^\w.-]/g, '_')}.pdf`;
  const { s3Config, getS3Client, publicUrlFor } = require('../utils/s3');
  let url = null;
  if (s3Config().bucket) {
    // Generate a fresh snapshot: a previous invoice_key can predate a payment
    // correction. Do not overwrite a link already sent to another recipient.
    const key = `${process.env.SHARE_LINK_PREFIX || ''}i/${require('crypto').randomBytes(16).toString('base64url')}`;
    const { PutObjectCommand } = require('@aws-sdk/client-s3');
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: s3Config().bucket,
        Key: key,
        Body: buffer,
        ContentType: 'application/pdf',
        ContentDisposition: `inline; filename="${filename}"`,
      })
    );
    url = publicUrlFor(key);
  }
  return { buffer, filename, url };
}

module.exports = { prepare };
