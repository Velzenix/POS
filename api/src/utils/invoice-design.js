'use strict';
// House of Sheora - gold invoice (landscape). generateInvoicePDF hands off to
// this file. The page is A4-landscape for a short bill and grows taller for a
// long one, so there is never an empty gap under the bill.
// To go back to the plain old invoice: set VELZENIX_CLASSIC_INVOICE=1, or
// delete this file. If a font file is missing the app falls back by itself.
// Images live in api/src/img: invoice-bg.jpg, sheora-logo.png,
// sheora-emblem.png, velzenix-logo.png. A missing image is simply skipped.
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');

// ---- edit these lines to change the words/images printed on every bill ----
const TAGLINE = 'STAY ELEGANT  \u2022  STAY RADIANT';
const FOOTER_ITEMS = ['Secure Payment', 'Shop Royal', '@houseofsheora'];
const POWERED_BY = 'Powered by Velzenix Infotech';
const BG_FILE = 'invoice-bg.jpg';
const BRAND_BANNER = 'sheora-logo.png'; // set to '' to print the shop name as text
const BRAND_EMBLEM = 'sheora-emblem.png'; // small mark on the TOTAL plate
const POWERED_LOGO = 'velzenix-logo.png';
// ---------------------------------------------------------------------------

const FONTS = {
  Serif: 'PlayfairDisplay_400Regular.ttf',
  SerifSemi: 'PlayfairDisplay_600SemiBold.ttf',
  SerifBold: 'PlayfairDisplay_700Bold.ttf',
  Script: 'GreatVibes_400Regular.ttf',
  Sym: 'DejaVuSansCondensed.ttf',
  SymBold: 'DejaVuSansCondensed-Bold.ttf',
};
// Playfair draws old-style digits (1 looks like a small I), so numbers use
// Noto Serif when it is installed, and Playfair otherwise.
const NUM_FONTS = { Num: 'NotoSerif-Regular.ttf', NumBold: 'NotoSerif-Bold.ttf' };
const fontPath = (f) => path.join(__dirname, '../fonts', f);
const imgPath = (f) => {
  if (!f) return null;
  const p = path.join(__dirname, '../img', f);
  return fs.existsSync(p) ? p : null;
};

const C = {
  maroon: '#5A0F18',
  gold: '#B98A2F',
  goldDark: '#8A6414',
  goldLight: '#E3C373',
  ink: '#4A2A22',
  muted: '#7A5C48',
  paper: '#FFFFFF',
};

const W = 842;
const MIN_H = 595;
const M = 40;
const R = W - M;
const CW = R - M;
const FOOTER_H = 70;

function resolveLogo(branch) {
  const raw = branch && typeof branch.logo === 'string' ? branch.logo.trim() : '';
  if (!raw || raw === 'store.png') return null;
  if (/^https?:\/\//i.test(raw)) return null;
  if (path.isAbsolute(raw) && fs.existsSync(raw)) return raw;
  const rel = raw.replace(/^[\\/]+/, '');
  const cands = [
    path.join(__dirname, '..', rel),
    path.join(__dirname, '..', '..', rel),
    path.join(process.cwd(), rel),
    path.join(process.cwd(), 'api', rel),
  ];
  return cands.find((c) => fs.existsSync(c)) || null;
}

// text the serif fonts can print (Latin, rupee, common punctuation)
const printable = (s) => /^[\n\r\x20-\x7E\u00A0-\u024F\u20B9\u2013\u2014\u2018-\u201D\u2022\u00B7]*$/.test(String(s || ''));

// ---------- background: the gold artwork, stretched safely for tall bills ----------
function background(doc, H) {
  const flat = () => doc.rect(0, 0, W, H).fill('#FFF6E4');
  const file = imgPath(BG_FILE);
  if (!file) return flat();
  try {
    const IW = 1536;
    const IH = 1024;
    const sx = W / IW;
    const bgH = IH * sx;
    if (H <= bgH * 1.2) {
      // short bill: cover the page, trimming a little off the sides
      const s = Math.max(sx, H / IH);
      doc.image(file, (W - IW * s) / 2, 0, { width: IW * s, height: IH * s });
    } else {
      // long bill: keep the decorated top and bottom, stretch the plain middle
      const T = bgH * 0.4;
      const B = bgH * 0.4;
      const mid = H - T - B;
      doc.save().rect(0, 0, W, T).clip();
      doc.image(file, 0, 0, { width: W, height: bgH });
      doc.restore();
      doc.save().rect(0, H - B, W, B).clip();
      doc.image(file, 0, H - bgH, { width: W, height: bgH });
      doc.restore();
      const sy = mid / (IH * 0.2);
      doc.save().rect(0, T - 0.5, W, mid + 1).clip();
      doc.image(file, 0, T - IH * 0.4 * sy, { width: W, height: IH * sy });
      doc.restore();
    }
  } catch (e) {
    flat();
  }
}

// ---------- the invoice ----------
function render(options) {
  const { data = {}, branch, res, config = {} } = options;
  const fonts = Object.assign({}, FONTS);
  Object.keys(NUM_FONTS).forEach((k) => {
    fonts[k] = fs.existsSync(fontPath(NUM_FONTS[k])) ? NUM_FONTS[k] : k === 'Num' ? FONTS.Serif : FONTS.SerifBold;
  });
  Object.values(FONTS).forEach((f) => {
    if (!fs.existsSync(fontPath(f))) throw new Error('missing font ' + f);
  });
  const wording = (key, fallback) =>
    require('../services/document-wording').label(options.wording, key, fallback);

  const {
    idField = 'sales_id',
    itemsField = 'items',
    customerField = 'customer',
    dateField = 'date',
  } = config;

  const currency = branch?.currency_type || '\u20B9';
  const cur = printable(currency) ? currency : 'Rs.';
  const money = (n) => `${cur} ${(Number(n) || 0).toFixed(2)}`;
  const storeName = branch?.branch_name || 'Store';
  const storeAddress = branch?.store_address || '';
  const storeEmail = branch?.store_email || '';
  const storePhone = branch?.store_telephone || '';
  const gstin =
    typeof branch?.branch_gstin_number === 'string' && branch.branch_gstin_number.trim()
      ? branch.branch_gstin_number.trim()
      : typeof data.branch_gstin_number === 'string'
        ? data.branch_gstin_number.trim()
        : '';

  const customer = data[customerField];
  const customerName = customer?.customer_name || data.customer_name || 'Walk-in Customer';
  const customerPhone = customer?.customer_phone || data.customer_phone || '';
  const customerEmail = customer?.customer_email || data.customer_email || '';
  const customerAddress = customer?.customer_address || data.customer_address || '';

  const saleDate = data[dateField] || data.createdAt;
  let formattedDate = '';
  let filenameDatePart = '';
  if (saleDate) {
    const d = new Date(saleDate);
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const da = String(d.getDate()).padStart(2, '0');
    let h = d.getHours();
    const mi = String(d.getMinutes()).padStart(2, '0');
    const ap = h >= 12 ? 'pm' : 'am';
    h = h % 12 || 12;
    formattedDate = `${da}/${mo}/${d.getFullYear()}   ${String(h).padStart(2, '0')}:${mi} ${ap}`;
    filenameDatePart = `${mo}_${da}_${d.getFullYear()}`;
  }
  const salesId = data[idField] || 'invoice';
  const pdfFilename = filenameDatePart ? `${salesId}_${filenameDatePart}` : salesId;

  const docTitle =
    config.title && config.title !== 'Sales Invoice.'
      ? config.title
      : gstin
        ? wording('lang_tax_invoice', 'TAX INVOICE')
        : wording('lang_sales_receipt', 'SALES RECEIPT');

  const items = data[itemsField] || [];
  const subtotal = parseFloat(data.sales_sub_total ?? data.items_subtotal ?? 0);
  const grandTotal = parseFloat(data.sales_total ?? data.items_total ?? data.grand_total ?? 0);
  const totalQty = items.reduce((s, it) => s + parseFloat(it.item_quantity || 0), 0);
  const extraDiscount = Math.abs(parseFloat(data.sale_extra_discount || 0));
  const partialBalance = parseFloat(data.partial_balance || 0);
  const paymentPending = parseFloat(data.payment_pending || 0);
  const isPartial = data.partial_check === 'true' || data.partial_check === true;
  const multi = data.multi_payment || {};
  const payLines = Object.entries(multi)
    .filter(([, a]) => parseFloat(a) > 0)
    .map(([m, a]) => `${String(m).toUpperCase()}   ${money(a)}`);
  const payText = payLines.length ? payLines.join('\n') : String(data.payment_mode || 'Cash').toUpperCase();
  const payFont = payLines.length ? 'NumBold' : 'SerifSemi';
  const paySize = payLines.length ? 12.5 : 15;
  const statusRaw = String(data.payment_status || 'Paid');
  const isPaid = statusRaw.toLowerCase() === 'paid';
  const logoFile = resolveLogo(branch);
  const banner = imgPath(BRAND_BANNER);
  const emblem = imgPath(BRAND_EMBLEM);
  const poweredLogo = imgPath(POWERED_LOGO);
  const hasDisc = items.some((it) => Number(it.item_discount) > 0 || Number(it.item_discount_percentage) > 0);

  // serif when the text is plain Latin, the wide-coverage font otherwise
  const pick = (s, serif) => (printable(s) ? serif : /Bold|Semi/.test(serif) ? 'SymBold' : 'Sym');

  const draw = (doc, H) => {
    Object.entries(fonts).forEach(([k, f]) => doc.registerFont(k, fontPath(f)));
    background(doc, H);

    const goldText = doc.linearGradient(M, 30, M + 460, 100);
    goldText.stop(0, '#8A6414').stop(0.5, '#D9B25A').stop(1, '#A67C1F');

    // ===== header: brand banner (left), identity (right) =====
    const info = [
      storeAddress,
      [storePhone, storeEmail].filter(Boolean).join('    \u00B7    '),
      gstin ? `GSTIN ${gstin}` : '',
    ].filter(Boolean);
    let hy;
    let bannerDrawn = false;
    if (banner) {
      try {
        doc.image(banner, M + 28, 14, { width: 370 });
        bannerDrawn = true;
      } catch (e) {
        /* fall back to the text header */
      }
    }
    if (bannerDrawn) {
      hy = 126;
      info.forEach((l) => {
        doc.font(pick(l, 'Num')).fontSize(9).fillColor(C.muted).text(l, M + 3, hy, { width: 420, align: 'center' });
        hy = doc.y + 1;
      });
    } else {
      const ecx = M + 44;
      const ecy = 74;
      doc.circle(ecx, ecy, 42).lineWidth(1.4).stroke(C.gold);
      doc.circle(ecx, ecy, 38).lineWidth(0.5).stroke(C.goldLight);
      let drewLogo = false;
      if (logoFile) {
        try {
          doc.image(logoFile, ecx - 30, ecy - 30, { fit: [60, 60], align: 'center', valign: 'center' });
          drewLogo = true;
        } catch (e) {
          /* a bad logo must never break a bill */
        }
      }
      if (!drewLogo) {
        doc.font('Script').fontSize(48).fillColor(C.gold)
          .text(String(storeName).trim().charAt(0).toUpperCase(), ecx - 40, ecy - 30, {
            width: 80, align: 'center', lineBreak: false,
          });
      }
      doc.moveTo(M + 104, 34).lineTo(M + 104, 112).lineWidth(0.8).stroke(C.goldLight);
      const nameX = M + 122;
      const nameW = 372;
      const nameFont = pick(storeName, 'SerifBold');
      let nameSize = 34;
      doc.font(nameFont).fontSize(nameSize);
      const nw = doc.widthOfString(storeName);
      if (nw > nameW) nameSize = Math.max(18, (nameSize * nameW) / nw);
      doc.font(nameFont).fontSize(nameSize).fillColor(goldText).text(storeName, nameX, 40, {
        width: nameW, lineBreak: false,
      });
      hy = 40 + nameSize + 8;
      info.forEach((l) => {
        doc.font(pick(l, 'Serif')).fontSize(9.5).fillColor(C.muted).text(l, nameX, hy, { width: nameW });
        hy = doc.y + 1;
      });
    }

    // identity block, right (on a soft panel so it stays readable over the artwork)
    const bx = 566;
    const bw = R - bx;
    doc.save();
    doc.roundedRect(bx - 16, 26, bw + 32, 124, 16).fillOpacity(0.6).fill('#FFFBF1');
    doc.restore();
    doc.font('SerifSemi').fontSize(11);
    const title = String(docTitle).toUpperCase();
    const tw = doc.widthOfString(title, { characterSpacing: 3 });
    const tx0 = bx + (bw - tw) / 2;
    doc.moveTo(bx, 46).lineTo(tx0 - 10, 46).lineWidth(0.8).stroke(C.gold);
    doc.moveTo(tx0 + tw + 10, 46).lineTo(R, 46).lineWidth(0.8).stroke(C.gold);
    doc.fillColor(C.goldDark).text(title, tx0, 40, { lineBreak: false, characterSpacing: 3 });
    doc.font(printable(salesId) ? 'NumBold' : 'SymBold').fontSize(20).fillColor(C.maroon)
      .text(`#${salesId}`, bx, 61, { width: bw, align: 'center', lineBreak: false });
    if (formattedDate) {
      doc.font('Num').fontSize(10.5).fillColor(C.ink);
      const dw = doc.widthOfString(formattedDate);
      const dx = bx + (bw - dw) / 2 + 9;
      doc.text(formattedDate, dx, 92, { lineBreak: false });
      const ccx = dx - 12;
      doc.circle(ccx, 98, 6.5).lineWidth(0.9).stroke(C.maroon);
      doc.moveTo(ccx, 94.5).lineTo(ccx, 98).lineTo(ccx + 2.8, 99.6).lineWidth(0.9).stroke(C.maroon);
    }
    const pillText = statusRaw.toUpperCase();
    doc.font('SerifBold').fontSize(11);
    const pw = doc.widthOfString(pillText, { characterSpacing: 1.6 }) + 56;
    const px = bx + (bw - pw) / 2;
    const pg = doc.linearGradient(px, 0, px + pw, 0);
    if (isPaid) pg.stop(0, '#B98A2F').stop(0.5, '#E3C373').stop(1, '#A87820');
    else pg.stop(0, '#A83232').stop(1, '#C0392B');
    doc.roundedRect(px, 114, pw, 26, 13).fill(pg);
    doc.roundedRect(px + 2, 116, pw - 4, 22, 11).lineWidth(0.5).stroke('#FFF3CC');
    if (isPaid) {
      doc.moveTo(px + 16, 127).lineTo(px + 20, 131).lineTo(px + 27, 122).lineWidth(2).strokeColor(C.paper).stroke();
    }
    doc.fillColor(C.paper).text(pillText, px + (isPaid ? 32 : 14), 121, { lineBreak: false, characterSpacing: 1.6 });

    // ===== cards =====
    let y = Math.max(hy, 150) + 12;
    const gap = 18;
    const cw = (CW - gap) / 2;
    const cTextX = 66;
    const cTextW = cw - cTextX - 14;
    const billLines = [
      customerAddress && { t: customerAddress, icon: '' },
      customerPhone && { t: customerPhone, icon: '\u260E' },
      customerEmail && { t: customerEmail, icon: '\u2709' },
    ].filter(Boolean);
    doc.font(pick(customerName, 'SerifBold')).fontSize(17);
    let leftH = doc.heightOfString(customerName, { width: cTextW }) + 4;
    doc.font('Num').fontSize(10.5);
    billLines.forEach((l) => {
      leftH += doc.heightOfString(l.t, { width: cTextW - 18 }) + 3;
    });
    doc.font(pick(payText, payFont)).fontSize(paySize);
    const rightH = doc.heightOfString(payText, { width: cTextW }) + 4;
    const cardH = Math.max(leftH, rightH) + 40;

    const frame = (x) => {
      doc.save();
      doc.roundedRect(x, y, cw, cardH, 14).fillOpacity(0.6).fill(C.paper);
      doc.restore();
      doc.roundedRect(x, y, cw, cardH, 14).lineWidth(1.2).stroke(C.gold);
      doc.roundedRect(x + 3, y + 3, cw - 6, cardH - 6, 11).lineWidth(0.4).stroke(C.goldLight);
    };
    const badge = (x) => {
      const bg2 = doc.linearGradient(x, y, x + 36, y + 36);
      bg2.stop(0, '#E3C373').stop(1, '#A87820');
      doc.circle(x + 32, y + 36, 19).fill(bg2);
      doc.circle(x + 32, y + 36, 19).lineWidth(0.8).stroke('#FFF3CC');
    };
    frame(M);
    badge(M);
    doc.circle(M + 32, y + 30, 4.6).fill(C.paper);
    doc.moveTo(M + 22, y + 46).bezierCurveTo(M + 22, y + 35.5, M + 42, y + 35.5, M + 42, y + 46).fill(C.paper);
    doc.font('SerifSemi').fontSize(10.5).fillColor(C.goldDark)
      .text(wording('lang_bill_to', 'BILL TO').toUpperCase(), M + cTextX, y + 14, { characterSpacing: 2.4, lineBreak: false });
    let cy2 = y + 30;
    doc.font(pick(customerName, 'SerifBold')).fontSize(17).fillColor(C.maroon)
      .text(customerName, M + cTextX, cy2, { width: cTextW });
    cy2 = doc.y + 4;
    billLines.forEach((l) => {
      if (l.icon) doc.font('Sym').fontSize(10).fillColor(C.gold).text(l.icon, M + cTextX, cy2 + 1, { lineBreak: false });
      doc.font(pick(l.t, 'Num')).fontSize(10.5).fillColor(C.ink)
        .text(l.t, M + cTextX + (l.icon ? 18 : 0), cy2, { width: cTextW - 18 });
      cy2 = doc.y + 3;
    });

    const px2 = M + cw + gap;
    frame(px2);
    badge(px2);
    doc.roundedRect(px2 + 21, y + 28, 22, 16, 2.5).fill(C.paper);
    doc.rect(px2 + 21, y + 32, 22, 3.6).fill(C.goldDark);
    doc.rect(px2 + 24, y + 39, 8, 2).fill(C.goldLight);
    doc.font('SerifSemi').fontSize(10.5).fillColor(C.goldDark)
      .text(wording('lang_payment', 'PAYMENT').toUpperCase(), px2 + cTextX, y + 14, { characterSpacing: 2.4, lineBreak: false });
    doc.font(pick(payText, payFont)).fontSize(paySize).fillColor(C.maroon)
      .text(payText, px2 + cTextX, y + 32, { width: cTextW });
    y += cardH + 18;

    // ===== items table =====
    const col = hasDisc
      ? {
          no: { x: M, w: 56 },
          item: { x: M + 84, w: 286 },
          qty: { x: M + 376, w: 84 },
          price: { x: M + 460, w: 100 },
          disc: { x: M + 560, w: 80 },
          amount: { x: M + 640, w: CW - 640 - 14 },
        }
      : {
          no: { x: M, w: 56 },
          item: { x: M + 84, w: 346 },
          qty: { x: M + 430, w: 100 },
          price: { x: M + 530, w: 110 },
          amount: { x: M + 640, w: CW - 640 - 14 },
        };
    const seps = hasDisc ? [M + 376, M + 460, M + 560, M + 640] : [M + 430, M + 530, M + 640];
    const hH = 34;
    const hg = doc.linearGradient(M, y, R, y);
    hg.stop(0, '#4A0C14').stop(0.5, '#6B1822').stop(1, '#4A0C14');
    doc.roundedRect(M, y, CW, hH, 10).fill(hg);
    doc.font('SerifBold').fontSize(12.5).fillColor(C.goldLight);
    const hy2 = y + 10;
    const head = (s, c, align) =>
      doc.text(String(s).toUpperCase(), c.x, hy2, { width: c.w, align, characterSpacing: 1.6, lineBreak: false });
    head('No.', col.no, 'center');
    head(wording('lang_item', 'ITEM'), col.item, 'left');
    head(wording('lang_qty_title', 'QTY'), col.qty, 'center');
    head(wording('lang_price_title', 'PRICE'), col.price, 'center');
    if (hasDisc) head(wording('lang_disc_short', 'DISC'), col.disc, 'center');
    head(wording('lang_amount', 'AMOUNT'), col.amount, 'right');
    seps.forEach((sx) => {
      doc.font('Sym').fontSize(8).fillColor(C.gold).text('\u2726', sx - 4, y + 13, { lineBreak: false });
    });
    const tableTop = y;
    y += hH;

    items.forEach((item, i) => {
      const name = item.item_name || item.name || 'Item';
      const qty = parseFloat(item.item_quantity || 0);
      const unit = item.unit || item.item_unit || '';
      const price = parseFloat(item.item_price || 0);
      const total = parseFloat(item.total_amount || 0);
      const discText =
        item.item_discount > 0
          ? money(item.item_discount)
          : item.item_discount_percentage > 0
            ? `${item.item_discount_percentage}%`
            : '--';
      const meta = [];
      if (item.tax > 0) meta.push(`Tax ${item.tax}%`);
      doc.font(pick(name, 'Num')).fontSize(12);
      const nh = doc.heightOfString(name, { width: col.item.w });
      const rowH = Math.max(46, nh + (meta.length ? 14 : 0) + 28);
      const ry = y;
      doc.save();
      doc.rect(M + 1, ry, CW - 2, rowH).fillOpacity(i % 2 ? 0.25 : 0.55).fill(C.paper);
      doc.restore();
      const ty = ry + (rowH - nh - (meta.length ? 14 : 0)) / 2;
      doc.font('Num').fontSize(11).fillColor(C.ink)
        .text(String(i + 1), col.no.x, ry + rowH / 2 - 6, { width: col.no.w, align: 'center', lineBreak: false });
      doc.font(pick(name, 'Num')).fontSize(12).fillColor(C.ink).text(name, col.item.x, ty, { width: col.item.w });
      if (meta.length) {
        doc.font('Num').fontSize(8.5).fillColor(C.muted)
          .text(meta.join('   \u00B7   '), col.item.x, doc.y + 2, { width: col.item.w });
      }
      const my = ry + rowH / 2 - 7;
      doc.font('Num').fontSize(11.5).fillColor(C.ink)
        .text(`${qty}${unit ? ' ' + unit : ''}`, col.qty.x, my, { width: col.qty.w, align: 'center', lineBreak: false });
      doc.text(money(price), col.price.x, my, { width: col.price.w, align: 'center', lineBreak: false });
      if (hasDisc) {
        doc.font('NumBold').fontSize(11).fillColor(C.goldDark)
          .text(discText, col.disc.x, my, { width: col.disc.w, align: 'center', lineBreak: false });
      }
      doc.font('NumBold').fontSize(13).fillColor(C.maroon)
        .text(money(total), col.amount.x, my - 1, { width: col.amount.w, align: 'right', lineBreak: false });
      y += rowH;
      if (i < items.length - 1) doc.moveTo(M + 10, y).lineTo(R - 10, y).lineWidth(0.4).stroke(C.goldLight);
    });
    const tableBottom = y;
    doc.roundedRect(M, tableTop, CW, tableBottom - tableTop, 10).lineWidth(1.3).stroke(C.gold);
    seps.concat([M + 70]).forEach((sx) => {
      doc.moveTo(sx, tableTop + hH).lineTo(sx, tableBottom).lineWidth(0.4).stroke(C.goldLight);
    });
    y += 22;

    // ===== thank-you (left) and totals (right) =====
    const topBlock = y;
    const gs = doc.linearGradient(M, y, M + 360, y + 80);
    gs.stop(0, '#8A6414').stop(0.5, '#D9B25A').stop(1, '#A67C1F');
    doc.font('Script').fontSize(60).fillColor(gs).text('Thank you', M + 64, y - 4, { lineBreak: false });
    const ty2 = y + 64;
    const shop = String(storeName).toUpperCase();
    doc.font(printable(shop) ? 'Serif' : 'Sym').fontSize(11).fillColor(C.ink)
      .text(`FOR SHOPPING WITH ${shop}`, M + 60, ty2, { characterSpacing: 0.8, lineBreak: false });
    let leftEnd = ty2 + 16;
    if (TAGLINE) {
      doc.font('Serif').fontSize(9.5).fillColor(C.goldDark)
        .text(TAGLINE, M + 62, leftEnd + 4, { characterSpacing: 2, lineBreak: false });
      leftEnd += 22;
    }

    const rx = 468;
    const rw = R - rx;
    let ry2 = topBlock;
    const trow = (label, value, color) => {
      doc.font('Serif').fontSize(13).fillColor(C.ink).text(label, rx + 12, ry2, { width: 140, lineBreak: false });
      doc.font('Num').fontSize(12).fillColor(color || C.ink)
        .text(value, rx + 150, ry2 + 1, { width: rw - 162, align: 'right', lineBreak: false });
      ry2 += 22;
      doc.moveTo(rx + 8, ry2 - 4).lineTo(R - 8, ry2 - 4).lineWidth(0.4).stroke(C.goldLight);
    };
    trow(wording('lang_bill_print_total_qty', 'Total qty'), String(totalQty));
    trow(wording('lang_subtotal', 'Subtotal'), money(subtotal));
    if (extraDiscount > 0) trow(wording('lang_extra_discount', 'Extra discount'), `- ${money(extraDiscount)}`);
    ry2 += 8;
    // ornate total plate
    const plateH = 58;
    const pgd = doc.linearGradient(rx, ry2, R, ry2 + plateH);
    pgd.stop(0, '#4A0C14').stop(0.5, '#6E1A24').stop(1, '#3E0A10');
    doc.roundedRect(rx, ry2, rw, plateH, 20).fill(pgd);
    doc.roundedRect(rx, ry2, rw, plateH, 20).lineWidth(2.4).stroke(C.gold);
    doc.roundedRect(rx + 5, ry2 + 5, rw - 10, plateH - 10, 15).lineWidth(0.7).stroke(C.goldLight);
    doc.circle(rx, ry2 + plateH / 2, 6).fill(C.gold);
    doc.circle(R, ry2 + plateH / 2, 6).fill(C.gold);
    let markDrawn = false;
    if (emblem) {
      try {
        doc.image(emblem, rx + 14, ry2 + plateH / 2 - 21, { fit: [48, 42], align: 'center', valign: 'center' });
        markDrawn = true;
      } catch (e) {
        /* use the letter instead */
      }
    }
    if (!markDrawn) {
      doc.circle(rx + 38, ry2 + plateH / 2, 20).lineWidth(1.2).stroke(C.goldLight);
      doc.font('Script').fontSize(28).fillColor(C.goldLight)
        .text(printable(storeName) ? String(storeName).trim().charAt(0).toUpperCase() : '', rx + 18, ry2 + 12, {
          width: 40, align: 'center', lineBreak: false,
        });
    }
    doc.font('SerifBold').fontSize(16).fillColor(C.goldLight)
      .text(String(wording('lang_total', 'TOTAL')).toUpperCase(), rx + 72, ry2 + 21, { characterSpacing: 2, lineBreak: false });
    doc.moveTo(rx + 160, ry2 + 12).lineTo(rx + 160, ry2 + plateH - 12).lineWidth(0.8).stroke(C.gold);
    doc.font('NumBold').fontSize(24).fillColor(C.paper)
      .text(money(grandTotal), rx + 168, ry2 + 17, { width: rw - 168 - 18, align: 'right', lineBreak: false });
    ry2 += plateH + 12;
    if (isPartial && partialBalance > 0) {
      trow(wording('lang_paid', 'Paid'), money(partialBalance));
      trow(wording('lang_balance_due_2', 'Balance due'), money(paymentPending), '#B03030');
    }

    const contentEnd = Math.max(leftEnd, ry2) + 16;

    // ===== footer, anchored to the bottom =====
    const fy = H - 44;
    const parts = FOOTER_ITEMS.filter(Boolean);
    if (parts.length) {
      doc.font('Serif').fontSize(11);
      const widths = parts.map((p) => doc.widthOfString(p) + 18);
      const sep = 34;
      const total = widths.reduce((a, b) => a + b, 0) + sep * (parts.length - 1);
      let fx = (W - total) / 2;
      parts.forEach((p, i) => {
        doc.font('Sym').fontSize(8).fillColor(C.gold).text('\u2726', fx, fy + 2, { lineBreak: false });
        doc.font('Serif').fontSize(11).fillColor(C.ink).text(p, fx + 14, fy, { lineBreak: false });
        fx += widths[i];
        if (i < parts.length - 1) {
          doc.moveTo(fx + sep / 2, fy - 2).lineTo(fx + sep / 2, fy + 14).lineWidth(0.6).stroke(C.gold);
          fx += sep;
        }
      });
    }
    // Velzenix branding: small, bottom centre
    if (POWERED_BY) {
      doc.font('SerifSemi').fontSize(7.5);
      const ptw = doc.widthOfString(POWERED_BY, { characterSpacing: 1.2 });
      const lw = poweredLogo ? 17 : 0;
      const sx0 = (W - (ptw + lw + (lw ? 5 : 0))) / 2;
      const py = H - 24;
      if (poweredLogo) {
        try {
          doc.image(poweredLogo, sx0, py - 4, { fit: [lw, lw] });
        } catch (e) {
          /* skip the logo */
        }
      }
      doc.font('SerifSemi').fontSize(7.5).fillColor(C.goldDark)
        .text(POWERED_BY, sx0 + (lw ? lw + 5 : 0), py + 1, { characterSpacing: 1.2, lineBreak: false });
    }
    return contentEnd;
  };

  // pass 1: measure on a tall scratch page, so nothing can throw once the
  // real response has started
  const scratch = new PDFDocument({ size: [W, 14000], margin: 0 });
  scratch.on('data', () => {});
  const endY = draw(scratch, 14000);
  scratch.end();
  const pageH = Math.min(14400, Math.max(MIN_H, Math.ceil(endY + FOOTER_H)));

  // pass 2: the real page, exactly as tall as the bill needs
  const doc = new PDFDocument({ size: [W, pageH], margin: 0 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${pdfFilename}.pdf"`);
  doc.pipe(res);
  draw(doc, pageH);
  doc.end();
}

module.exports = { render };
