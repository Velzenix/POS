/* One label renderer for single-item, bulk, roll and A4 printing. */
(function (root, factory) {
    'use strict';
    var api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.VelzenixShelfLabels = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
    'use strict';
    function geometry(s) {
        ['width', 'height', 'margin', 'gap'].forEach(function (key) {
            if (!Number.isFinite(s[key]) || s[key] < 0) throw Error('Enter valid label dimensions.');
        });
        if (s.width < 10 || s.height < 10) throw Error('Labels must be at least 10 mm wide and high.');
        if (s.paper === 'roll') return { columns: 1, rows: 1, capacity: 1, start: 1, width: s.width, height: s.height };
        var columns = Math.floor((210 - 2 * s.margin + s.gap) / (s.width + s.gap));
        var rows = Math.floor((297 - 2 * s.margin + s.gap) / (s.height + s.gap));
        if (columns < 1 || rows < 1) throw Error('Labels do not fit on A4. Reduce size, margins or gaps.');
        var capacity = columns * rows;
        if (!Number.isInteger(s.start) || s.start < 1 || s.start > capacity) throw Error('Starting position must be between 1 and ' + capacity + '.');
        return { columns: columns, rows: rows, capacity: capacity, start: s.start, width: 210, height: 297 };
    }
    function count(entries) {
        return entries.reduce(function (n, entry) {
            if (!Number.isInteger(entry.copies) || entry.copies < 1 || entry.copies > 999) throw Error('Copies must be between 1 and 999.');
            return n + entry.copies;
        }, 0);
    }
    function slots(entries, layout, page, from, amount) {
        var total = count(entries), first = from == null ? 1 : from, limit = amount == null ? total : amount;
        if (!Number.isInteger(first) || first < 1 || first > total) throw Error('Choose a valid first label.');
        if (!Number.isInteger(limit) || limit < 1 || limit > 2000) throw Error('Print up to 2,000 labels per batch.');
        limit = Math.min(limit, total - first + 1);
        var pages = Math.ceil((layout.start - 1 + limit) / layout.capacity);
        if (!Number.isInteger(page) || page < 0 || page >= pages) throw Error('Choose a valid page.');
        var offsets = [], running = 0;
        entries.forEach(function (entry) { offsets.push(running); running += entry.copies; });
        var cells = [];
        for (var i = 0; i < layout.capacity; i++) {
            var position = page * layout.capacity + i - layout.start + 1;
            if (position < 0 || position >= limit) { cells.push(null); continue; }
            var index = first - 1 + position, owner = 0;
            while (owner + 1 < offsets.length && offsets[owner + 1] <= index) owner++;
            cells.push(entries[owner].item);
        }
        return { cells: cells, pages: pages, amount: limit, total: total };
    }
    function css(s, g, browserPrint) {
        return '@page{size:' + (s.paper === 'a4' ? 'A4' : browserPrint ? 'portrait' : s.width + 'mm ' + s.height + 'mm') + ';margin:0}' +
            'html,body{margin:0;padding:0}*{box-sizing:border-box}.sl-sheet{width:' + g.width + 'mm;height:' + g.height + 'mm;' +
            'padding:' + (s.paper === 'a4' ? s.margin : 0) + 'mm;display:grid;grid-template-columns:repeat(' + g.columns + ',' + s.width + 'mm);' +
            'grid-template-rows:repeat(' + g.rows + ',' + s.height + 'mm);gap:' + (s.paper === 'a4' ? s.gap : 0) + 'mm;break-after:page;overflow:hidden}' +
            '.sl-sheet:last-child{break-after:auto}.sl-label{width:' + s.width + 'mm;height:' + s.height + 'mm;padding:1mm;overflow:hidden;' +
            'display:flex;flex-direction:column;justify-content:' + ((s.previewPaper || s.paper) === 'roll' ? 'flex-start' : 'center') + ';gap:1px;border:' + (s.guides ? '.15mm dashed #aaa' : 'none') + ';font-family:' + s.font + ';font-size:' + s.fontSize + 'px;text-align:' + s.align +
            ';font-weight:' + (s.fontOptions?.includes('bold') ? '700' : '400') + ';font-style:normal' +
            ';color:' + s.ink + ';background:' + s.background + ';print-color-adjust:exact;-webkit-print-color-adjust:exact}' +
            '.sl-label.sl-with-image{flex-direction:row;align-items:center;gap:2mm}.sl-label-content{display:flex;flex-direction:column;min-width:0;flex:1;max-height:100%;gap:1px}.sl-product-image{object-fit:contain;max-height:100%;flex-shrink:0}.sl-label p{margin:0;line-height:1.15;overflow-wrap:anywhere}.sl-name{font-weight:' + (s.nameBold === false ? 400 : 700) + ';font-size:' + (s.nameSize ?? s.fontSize * 1.35) + 'px}.sl-price{font-weight:' + (s.priceBold === false ? 400 : 700) + ';font-size:' + (s.priceSize ?? s.fontSize * 2.6) + 'px}.sl-barcode{display:block;flex-shrink:1;min-height:0;max-width:100%;max-height:45%;' +
            'margin-left:' + (s.align === 'left' ? '0' : 'auto') + ';margin-right:' + (s.align === 'right' ? '0' : 'auto') + '}.sl-foot{font-size:' + (s.footSize ?? s.fontSize * .75) + 'px;font-weight:' + (s.footBold ? 700 : 400) + ';font-style:normal}.sl-shop{font-size:' + (s.shopSize ?? s.fontSize * .75) + 'px;font-weight:' + (s.shopBold ? 700 : 400) + ';font-style:normal}';
    }
    function validateDesign(s) {
        if (!/^[a-zA-Z ,\-]+$/.test(s.font) || !['left', 'center', 'right'].includes(s.align) || !/^#[a-f\d]{6}$/i.test(s.background) || !/^#[a-f\d]{6}$/i.test(s.ink)) throw Error('Invalid label design.');
        ['name', 'price', 'shop', 'foot'].forEach(function (key) { if (s[key + 'Size'] !== undefined && (!Number.isFinite(s[key + 'Size']) || s[key + 'Size'] < 3 || s[key + 'Size'] > 96)) throw Error('Text sizes must be between 3 and 96 pixels.'); });
        if (!Number.isFinite(s.fontSize) || s.fontSize < 3 || s.fontSize > 36) throw Error('Choose a font size between 3 and 36.');
    }
    function label(doc, item, s, barcode) {
        if (!Number.isFinite(item.label_price)) throw Error(item.name + ': ' + (item.label_price_error || 'A fixed price is required.'));
        var div = doc.createElement('div'); div.className = 'sl-label'; var P=function(id){try{var e=root.document.getElementById(id);return e?Number(e.value)||0:0;}catch(_){return 0;}}; var T=function(id){return 'transform:translate('+P('sl-'+id+'-x')+'px,'+P('sl-'+id+'-y')+'px)';};
        if (s.dumbbellMrp) {
            div.style.cssText += ';flex-direction:row;justify-content:flex-start;align-items:center;padding:.5mm 1mm;gap:0'; div.style.paddingLeft = (1 + (s.padLeft || 0)) + 'mm';
            var mkEnd = function (txt, size, txt2) { var end = doc.createElement('div'); end.style.cssText = 'width:' + (s.padHalf || 26) + 'mm;flex:none;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden'; [txt, txt2].filter(Boolean).forEach(function (t) { var p = doc.createElement('p'); p.textContent = t; p.style.cssText = 'margin:0;line-height:1.1;white-space:nowrap;font-family:' + s.font + ';font-size:' + (t.indexOf('MRP:') === 0 ? (s.padMrpSize || 13) : Math.min(size + 4, t.length > 9 ? 11 : 13)) + 'px;font-weight:700'; end.appendChild(p); }); return end; };
            var codeTxt = String(item.sku || item.item_code || (String(item.name || '').split(' - ')[1] || '').trim() || item.barcode_id || '').replace(/^SD-/i, '');
            var mrpVal = Number(item.mrp_price) > 0 ? Number(item.mrp_price) : item.label_price;
            var catTxt = String(item.category_name || (item.category && item.category.name) || item.category || '').trim(); var leftEnd = mkEnd('', s.fontSize || 9, ''); if (item.barcode_id) { var bsvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg'); bsvg.style.cssText = 'display:block;width:' + (s.padBarW || 22) + 'mm;height:' + (s.padBarH || 13) + 'px'; leftEnd.appendChild(bsvg); barcode(bsvg, String(item.barcode_id), { format: s.format, width: s.barWidth || 1, height: s.padBarH || 13, margin: 0, displayValue: false, lineColor: s.ink, background: s.background }); } var codeP = doc.createElement('p'); codeP.textContent = codeTxt; codeP.style.cssText = 'margin:1px 0 0;line-height:1.1;white-space:nowrap;font-family:' + s.font + ';font-size:' + (s.padCodeSize || 11) + 'px;font-weight:700'; leftEnd.appendChild(codeP); leftEnd.style.transform = 'translate(' + (s.padCodeX || 0) + 'px,' + (s.padY || 0) + 'px)'; div.appendChild(leftEnd);
            var rightEnd = mkEnd('MRP: ' + Number(mrpVal).toFixed(2), s.priceSize || 11, ''); rightEnd.style.transform = 'translate(' + (s.padMrpX || 0) + 'px,' + (s.padY || 0) + 'px)'; var nameP=doc.createElement('p'); nameP.textContent=String(item.name||'').replace(/\s*-\s*[A-Za-z]{1,4}-[A-Za-z0-9]+\s*$/,'').replace(/\s+[A-Za-z]{1,4}-[A-Za-z0-9]+\s*$/,'').trim().toUpperCase(); nameP.style.cssText='margin:0;line-height:1.05;white-space:nowrap;font-family:'+s.font+';font-size:'+(s.padNameSize||11)+'px;font-weight:700'; rightEnd.insertBefore(nameP,rightEnd.firstChild); div.appendChild(rightEnd);
            return div;
        }
        if (s.dumbbell) { var P=function(id){try{var e=root.document.getElementById(id);return e?Number(e.value)||0:0;}catch(_){return 0;}}; var T=function(id){return ';transform:translate('+P('sl-'+id+'-x')+'px,'+P('sl-'+id+'-y')+'px)';};
            div.style.cssText += ';flex-direction:row;justify-content:flex-start;align-items:center;padding:.5mm 1mm;gap:0';
            var left = doc.createElement('div'), right = doc.createElement('div');
            left.style.cssText = 'width:29mm;flex:none;text-align:center;overflow:visible'+T('bar');
            right.style.cssText = 'width:29mm;flex:none;height:100%;display:flex;flex-direction:column;justify-content:center;overflow:visible;font-family:'+s.font; right.style.textAlign=s.align;
            if (item.barcode_id) {
                var bsvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
                bsvg.style.cssText = 'display:block;width:100%;height:'+(s.barHeight||30)+'px';
                left.appendChild(bsvg);
                barcode(bsvg, String(item.barcode_id), { format: s.format, width: s.barWidth||1, height: s.barHeight||30, margin: s.barMargin||0, marginTop: s.top||0, marginBottom: s.bottom||0, marginLeft: s.left||0, marginRight: s.right||0, displayValue: false, lineColor: s.ink, background: s.background });
                var code = doc.createElement('p'); code.textContent = String(item.sku||item.item_code||(String(item.name||'').split(' - ')[1]||'').trim()||item.barcode_id).replace(/^SD-/i,''); code.style.cssText='line-height:1;'+T('code').slice(1)+';margin:'+(s.textMargin||0)+'px 0 0;font-size:'+(s.fontSize||7)+'px;font-weight:'+((s.fontOptions||'').includes('bold')?700:400)+';font-style:'+((s.fontOptions||'').includes('italic')?'italic':'normal'); left.appendChild(code);
            }
            if (s.shop) { var sh = doc.createElement('p'); sh.style.cssText='line-height:.95;'+T('shop').slice(1)+';margin:0;font-size:'+(s.shopSize||7)+'px;font-weight:'+(s.shopBold?700:400); sh.textContent = s.shop; right.appendChild(sh); }
            var nm = doc.createElement('p'); nm.className = 'sl-name'; nm.textContent = String(item.name||'').replace(/\s*-\s*[A-Za-z]{1,4}-[A-Za-z0-9]+\s*$/,'').replace(/\s+[A-Za-z]{1,4}-[A-Za-z0-9]+\s*$/,'').trim().toUpperCase(); nm.style.cssText='line-height:.95;'+T('name').slice(1)+';margin:0;font-size:'+(s.nameSize||8)+'px;font-weight:'+(s.nameBold?700:400); right.appendChild(nm);
            var pr = doc.createElement('p'); pr.className = 'sl-price'; pr.style.cssText='line-height:.95;'+T('price').slice(1)+';margin:0;font-size:'+(s.priceSize||11)+'px;font-weight:'+(s.priceBold?700:400);
            pr.textContent = 'MRP: ' + Number(Number(item.mrp_price) > 0 ? item.mrp_price : item.label_price).toFixed(2);
            right.appendChild(pr);
            var xp=[];if(s.manualSize)xp.push('Size '+s.manualSize);if(s.xSku&&(item.sku||item.item_code||item.code))xp.push(item.sku||item.item_code||item.code);if(s.xCategory&&(item.category_name||item.category))xp.push(item.category_name||item.category);if(s.xSize&&(item.variant_value||item.size||item.variant_name||item.variant))xp.push(item.variant_value||item.size||item.variant_name||item.variant);if(s.xUnit&&(item.unit_name||item.unit))xp.push(item.unit_name||item.unit);if(s.xRack&&((item.stock_locations&&item.stock_locations[0])||item.rack||item.location))xp.push((item.stock_locations&&item.stock_locations[0])||item.rack||item.location);if(s.xBatch&&(item.batch_no||item.batch))xp.push('Batch '+(item.batch_no||item.batch));if(s.xVendor&&(item.supplier_name||item.vendor_name||item.supplier||item.vendor))xp.push(item.supplier_name||item.vendor_name||item.supplier||item.vendor);if(s.xOffer&&Number(item.mrp_price)>Number(item.label_price))xp.push(Math.round((1-item.label_price/item.mrp_price)*100)+'% OFF');if(s.xTax)xp.push('Incl. of all taxes');if(s.xCustom)xp.push(s.xCustom);if(s.mfg&&item.items_mfg_date)xp.push('MFG '+String(item.items_mfg_date).split(' ')[0]);if(s.exp&&item.items_expiry_date)xp.push('EXP '+String(item.items_expiry_date).split(' ')[0]);if(s.address)xp.push(s.address);if(s.date)xp.push(s.printedDate);if(xp.length){var sk=doc.createElement('p');sk.style.cssText=T('foot').slice(1)+';font-size:'+(s.footSize||7)+'px;font-weight:'+(s.footBold?700:400)+';line-height:1.1;margin:0;white-space:nowrap;overflow:hidden';sk.textContent=xp.join(' | ');right.appendChild(sk);}
            div.appendChild(left); div.appendChild(right);
            return div;
        }
        function text(value, cls) { var p = doc.createElement('p'); p.className = cls || ''; p.textContent = value; var m={'sl-name':'name','sl-price':'price','sl-shop':'shop','sl-foot':'foot'}[cls]; if(m)p.style.cssText=T(m); div.appendChild(p); }
        text(String(item.name||'').replace(/\s*-\s*[A-Za-z]{1,4}-[A-Za-z0-9]+\s*$/,'').replace(/\s+[A-Za-z]{1,4}-[A-Za-z0-9]+\s*$/,'').trim(), 'sl-name');
        if ((s.codeKind || (s.barcode === false ? 'none' : 'barcode')) === 'barcode' && item.barcode_id) {
            var svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.classList.add('sl-barcode'); svg.style.cssText=T('bar'); div.appendChild(svg);
            barcode(svg, String(item.barcode_id), { format: s.format, width: s.barWidth, height: s.barHeight, margin: s.barMargin,
            marginTop: s.top, marginBottom: s.bottom, marginLeft: s.left, marginRight: s.right,
            displayValue: false, textMargin: s.textMargin, font: s.font, fontSize: s.fontSize,
            textAlign: s.align, fontOptions: s.fontOptions || '', lineColor: s.ink, background: s.background });
        }
        if(item.barcode_id){var _c=String(item.sku||item.item_code||(String(item.name||'').match(/-([A-Za-z0-9]+)\s*$/)||[])[1]||item.barcode_id).replace(/^SD-/i,'');var _p=doc.createElement('p');_p.className='sl-code-below';_p.textContent=_c;_p.style.cssText='margin:0;line-height:1;transform:translate('+(s.codeX||0)+'px,'+(s.codeY||0)+'px);font-size:'+(s.codeSize||s.fontSize||9)+'px;font-weight:'+(s.codeBold===false?400:700)+'';div.appendChild(_p);}
        if (s.codeKind === 'qr') {
            var payload = s.qrSource === 'custom' ? s.qrCustom : String(item.barcode_id || item.sku || item.item_code || '').trim();
            if (payload) {
                var matrix = root.VelzenixLabelQR.create(payload, { errorCorrectionLevel: 'M' }).modules;
                var qr = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
                qr.setAttribute('viewBox', '0 0 ' + (matrix.size + 8) + ' ' + (matrix.size + 8));
                qr.setAttribute('class', 'sl-qr'); qr.setAttribute('role', 'img'); qr.setAttribute('aria-label', 'QR code');
                qr.style.cssText = 'width:' + (s.qrSize || 12) + 'mm;height:' + (s.qrSize || 12) + 'mm;max-width:100%;flex-shrink:0;align-self:center;background:white;'+T('bar');
                var path = doc.createElementNS('http://www.w3.org/2000/svg', 'path'), pixels = '';
                for (var y = 0; y < matrix.size; y++) for (var x = 0; x < matrix.size; x++) if (matrix.get(y, x)) pixels += 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z';
                path.setAttribute('d', pixels); path.setAttribute('fill', '#000'); qr.appendChild(path); div.appendChild(qr);
            }
        }
        text((s.pricePrefix === 'mrp' ? 'MRP ' : s.pricePrefix === 'symbol' ? s.currency + ' ' : '') + item.label_price.toFixed(item.label_currency_digits ?? 2), 'sl-price');
        if (s.mrp && Number(item.mrp_price) > 0) text('MRP ' + Number(item.mrp_price).toFixed(item.label_currency_digits ?? 2), 'sl-foot');
var xParts=[];
if(s.xSku&&(item.sku||item.item_code||item.code))xParts.push(item.sku||item.item_code||item.code);
if(s.xCategory&&(item.category_name||item.category))xParts.push(item.category_name||item.category);
if(s.xSize&&(item.variant_value||item.size||item.variant_name||item.variant))xParts.push(item.variant_value||item.size||item.variant_name||item.variant);
if(s.xUnit&&(item.unit_name||item.unit))xParts.push(item.unit_name||item.unit);
if(xParts.length)text(xParts.join(' | '),'sl-foot');
if(s.xRack&&((item.stock_locations&&item.stock_locations[0])||item.rack||item.location))text((item.stock_locations&&item.stock_locations[0])||item.rack||item.location,'sl-foot');
if(s.xBatch&&(item.batch_no||item.batch))text('Batch '+(item.batch_no||item.batch),'sl-foot');
if(s.xVendor&&(item.supplier_name||item.vendor_name||item.supplier||item.vendor))text(item.supplier_name||item.vendor_name||item.supplier||item.vendor,'sl-foot');
if(s.xOffer&&Number(item.mrp_price)>Number(item.label_price))text(Math.round((1-item.label_price/item.mrp_price)*100)+'% OFF','sl-foot');
if(s.xTax)text('Incl. of all taxes','sl-foot');
if(s.xCustom)text(s.xCustom,'sl-foot');
        if(s.manualSize){var _sz=doc.createElement('p');_sz.className='sl-size-line';_sz.textContent='Size '+s.manualSize;_sz.style.cssText='margin:0;line-height:1;font-size:'+(s.sizeSize||9)+'px;font-weight:'+(s.sizeBold?700:400)+';transform:translate('+(s.sizeX||0)+'px,'+(s.sizeY||0)+'px)';div.appendChild(_sz);}
        if (s.mfg && item.items_mfg_date) text('MFG ' + String(item.items_mfg_date).split(' ')[0], 'sl-foot');
        if (s.exp && item.items_expiry_date) text('EXP ' + String(item.items_expiry_date).split(' ')[0], 'sl-foot');
        if (s.shop) text(s.shop, 'sl-shop');
        if (s.address) text(s.address, 'sl-foot');
        if (s.date) text(s.printedDate, 'sl-foot');
        if (s.photo && item.image) {
            try {
                var url = new URL(item.image, doc.baseURI);
                if (!['http:', 'https:'].includes(url.protocol) && !/^data:image\/(png|jpeg|webp|gif);base64,/i.test(url.href)) return div;
                var content = doc.createElement('div'); content.className = 'sl-label-content';
                while (div.firstChild) content.appendChild(div.firstChild);
                var img = doc.createElement('img'); img.className = 'sl-product-image'; img.alt = '';
                img.style.width = (s.photoWidth || 30) + '%'; img.src = url.href;
                div.classList.add('sl-with-image');
                img.onerror = function () { img.remove(); div.classList.remove('sl-with-image'); };
                if (s.photoSide === 'right') { div.appendChild(content); div.appendChild(img); }
                else { div.appendChild(img); div.appendChild(content); }
            } catch (_) { /* Invalid image URLs leave the product text visible. */ }
        }
        return div;
    }
    function sheet(doc, cells, s, barcode) {
        var page = doc.createElement('div'); page.className = 'sl-sheet';
        cells.forEach(function (item) { page.appendChild(item ? label(doc, item, s, barcode) : doc.createElement('div')); });
        return page;
    }
    var state = { entries: [], byId: new Map(), viewIds: [], filters: {}, step: 0, furthestStep: 0, page: 0, productPage: 1, totalPages: 1, total: 0, loading: false, printing: false, bulkLoading: false, token: 0, loadError: null, completeKey: null };
    var searchTimer;
    function $() { return root.jQuery.apply(null, arguments); }
    function t(key, fallback) { return root.VelzenixPro?.i18n?.t(key, fallback) || fallback; }
    function filters() {
        var result = Object.assign({}, state.filters), search = String($('#sl-search').val() || '').trim();
        if ($('#sl-category').val()) result.category_id = $('#sl-category').val();
        var added=$('#sl-added').val(); if(added){var d=new Date();d.setHours(0,0,0,0);var end=null;
        if(added==='yesterday'){end=new Date(d);d.setDate(d.getDate()-1);}
        else if(added==='7')d.setDate(d.getDate()-6);
        else if(added==='30')d.setDate(d.getDate()-29);
        else if(added==='month')d.setDate(1);
        result.createdAt={$gte:d.toISOString()}; if(end)result.createdAt.$lt=end.toISOString();}
        if (search) {
            var escaped = search.split('').map(function (c) { return ['.', '*', '+', '?', '^', '$', '{', '}', '(', ')', '|', '[', ']', String.fromCharCode(92)].includes(c) ? String.fromCharCode(92) + c : c; }).join('');
            var terms = { $or: [{ name: { $regex: escaped, $options: 'i' } }, { barcode_id: { $regex: escaped, $options: 'i' } }] };
            if (result.$or) { result.$and = (result.$and || []).concat([{ $or: result.$or }, terms]); delete result.$or; }
            else result.$or = terms.$or;
        }
        return result;
    }
    function settings() {
        var s = {
            paper: $('#sl-paper').val(), dumbbell: $('#sl-preset').val() === 'dumbbell', dumbbellMrp: $('#sl-preset').val() === 'dumbbellmrp', padHalf: Number($('#sl-pad-half').val()||26), padBarW: Number($('#sl-pad-barw').val()||22), padBarH: Number($('#sl-pad-barh').val()||13), padLeft: Number($('#sl-pad-left').val()||0), padCodeSize: Number($('#sl-pad-code-size').val()||11), padNameSize: Number($('#sl-pad-name-size').val()||11), padMrpSize: Number($('#sl-pad-mrp-size').val()||13), padCodeX: Number($('#sl-pad-code-x').val()||0), padMrpX: Number($('#sl-pad-mrp-x').val()||0), padY: Number($('#sl-pad-y').val()||0), width: Number($('#sl-width').val()), height: Number($('#sl-height').val()),
            margin: Number($('#sl-margin').val()), gap: Number($('#sl-gap').val()), start: Number($('#sl-start').val()), guides: $('#sl-guides').is(':checked'),
            font: $('#font').val(), fontSize: Number($('#bar-fontSize').val()), align: $('#view_print_lable .text-align.btn-primary').val() || 'center',
            fontOptions: $('#view_print_lable .font-option.btn-primary').map(function () { return this.value; }).get().join(' '),
            background: $('#background-color').val(), ink: $('#line-color').val(), format: $('#barcodeLabelType').val(),
            barWidth: Number($('#bar-width').val()), barHeight: Number($('#bar-height').val()), barMargin: Number($('#bar-margin').val()), textMargin: Number($('#bar-text-margin').val()),
            top: Number($('#margin_top').val()), bottom: Number($('#margin_bottom').val()), left: Number($('#margin_left').val()), right: Number($('#margin_right').val()),
            codeKind: $('#sl-code-kind').val(), qrSource: $('#sl-qr-source').val(), qrCustom: String($('#sl-qr-custom').val() || '').trim(), qrSize: Number($('#sl-qr-size').val()),
            photo: $('#sl-photo').is(':checked'), photoSide: $('#sl-photo-side').val(), photoWidth: Number($('#sl-photo-width').val()),
            barcode: $('#sl-show-barcode').is(':checked'), barText: false, mrp: $('#sl-mrp').is(':checked'), pricePrefix: $('#sl-price-prefix').val() || 'none', manualSize: ($('#sl-manual-size').val()||''), codeSize: Number($('#sl-code-size').val()||0), codeBold: $('#sl-code-bold').is(':checked'), codeX:Number($('#sl-code-x2').val()||0), codeY:Number($('#sl-code-y2').val()||0), sizeSize:Number($('#sl-size-size').val()||9), sizeBold:$('#sl-size-bold').is(':checked'), sizeX:Number($('#sl-size-x').val()||0), sizeY:Number($('#sl-size-y').val()||0), xSku: $('#sl-x-sku').is(':checked'), xCategory: $('#sl-x-category').is(':checked'), xSize: $('#sl-x-size').is(':checked'), xUnit: $('#sl-x-unit').is(':checked'), xRack: $('#sl-x-rack').is(':checked'), xBatch: $('#sl-x-batch').is(':checked'), xVendor: $('#sl-x-vendor').is(':checked'), xOffer: $('#sl-x-offer').is(':checked'), xTax: $('#sl-x-tax').is(':checked'), xCustom: ($('#sl-x-custom').val() || '').trim(), mfg: $('#mfg_checkbox').is(':checked'), exp: $('#exp_checkbox').is(':checked'),
            shop: $('#sl-shop').is(':checked') ? root.VelzenixPro.local.get('branchname') || '' : '', address: $('#address-value').val(),
            date: $('#sl-date').is(':checked'), printedDate: new Date().toLocaleDateString(), currency: root.VelzenixPro.local.get('currencySign') || ''
        };
        ['name', 'price', 'shop', 'foot'].forEach(function (key) { s[key + 'Size'] = Number($('#sl-' + key + '-size').val()); s[key + 'Bold'] = $('#sl-' + key + '-bold').is(':checked'); });
        if (s.codeKind === 'qr' && (!Number.isFinite(s.qrSize) || s.qrSize < 10 || s.qrSize > 60)) throw Error('QR size must be between 10 and 60 mm.');
        if (s.photo && (!Number.isFinite(s.photoWidth) || s.photoWidth < 15 || s.photoWidth > 50)) throw Error('Image width must be between 15% and 50%.');
        validateDesign(s); geometry(s); return s;
    }
    function chosen() { return state.entries.filter(function (e) { return e.selected; }); }
    function error(e) { $('#sl-status').text(e.message || String(e)); $('#sl-print,#sl-test').prop('disabled', true); }
    function selectedCount() {
        var entries = chosen(), copies;
        try { copies = count(entries); } catch (_) { copies = '—'; }
        $('#sl-selection-count').text(entries.length + ' ' + t('lang_sl_products_count', 'products') + ' · ' + copies + ' ' + t('lang_sl_labels_count', 'labels'));
        $('#sl-clear').prop('disabled', !entries.length && !state.bulkLoading);
        $('#sl-apply-copies').prop('disabled', !entries.length);
        $('#sl-next-step').prop('disabled', !entries.length || state.loading || !!state.loadError);
        $('[data-sl-step]').each(function () { var step = Number(this.getAttribute('data-sl-step')); this.disabled = step > 0 && (!entries.length || step > state.furthestStep + 1 || state.loading || !!state.loadError); });
        var current = state.entries.filter(function (e) { return state.viewIds.includes(String(e.item._id)); });
        var selected = current.filter(function (e) { return e.selected; }).length;
        $('#sl-page-all').prop('checked', current.length > 0 && selected === current.length).prop('indeterminate', selected > 0 && selected < current.length).prop('disabled', !current.length);
        var complete = state.completeKey === JSON.stringify(filters());
        $('#sl-all').prop('checked', state.bulkLoading || (complete && state.total > 0 && current.length > 0 && selected === current.length && matchingEntries().every(function (e) { return e.selected; })))
            .prop('indeterminate', !state.bulkLoading && selected > 0 && !(complete && matchingEntries().every(function (e) { return e.selected; }))).prop('disabled', state.loading && !state.bulkLoading);
    }
    function matchingEntries() {
        var search = String($('#sl-search').val() || '').trim().toLowerCase(), category = $('#sl-category').val();
        return state.entries.filter(function (e) { return (!category || String(e.item.category_id) === category) && (!search || (e.item.name + ' ' + (e.item.barcode_id || '')).toLowerCase().includes(search)); });
    }
    function mountPreview(host, cells, s, g) {
        var doc = root.document, page = sheet(doc, cells, s, root.JsBarcode), style = doc.createElement('style'), allCss = css(s, g);
        // Scope preview rules: printing's html/body and @page rules never affect the application.
        style.textContent = allCss.slice(allCss.indexOf('.sl-sheet')).replace(/(^|})(\.sl-[^{]+)/g, '$1' + host + ' $2');
        var $host = $(host).empty().append(style, page);
        var thermal = s.paper === 'roll' && $('#sl-print-method').val() === 'thermal';
        var previewWidth = thermal ? 80 : g.width;
        var available = $host.parent().width() || 400;
        var scale = Math.min(1.4, available / (previewWidth * 96 / 25.4));
        if (s.paper === 'a4' && host !== '#sl-sample') {
            if (host === '#sl-preview' && $('#sl-preview-zoom').val() === 'actual') scale = 1;
            else {
                var availableHeight = Math.min(720, (root.innerHeight || 900) - 280);
                if (host === '#sl-preview') {
                    var body = $('#view_print_lable .sl-body')[0], area = $host.parent()[0];
                    var bodyTop = body.getBoundingClientRect().top, areaTop = area.getBoundingClientRect().top;
                    var bodyLimit = parseFloat($(body).css('max-height')) || (root.innerHeight || 900) - 255;
                    availableHeight = Math.max(160, Math.min(bodyTop + bodyLimit, (root.innerHeight || 900) - 100) - areaTop - 44);
                }
                scale = Math.min(scale, availableHeight / (g.height * 96 / 25.4));
            }
        }
        $(page).css({ transform: 'scale(' + scale + ')', transformOrigin: 'top left', marginLeft: thermal ? 4 * 96 / 25.4 * scale + 'px' : 0 });
        $host.css({ width: previewWidth * 96 / 25.4 * scale + 'px', height: g.height * 96 / 25.4 * scale + 'px', background: '#fff' });
        $host.attr('aria-label', thermal ? '80 mm roll, 72 mm printable width. Printer feed and cutter margins vary.' : 'Label print preview');
        return page;
    }
    var presets = {
        a4: { paper: 'a4', width: 63, height: 33, margin: 5, gap: 2 },
        a4small: { paper: 'a4', width: 48, height: 25, margin: 5, gap: 2 },
        a4large: { paper: 'a4', width: 99, height: 38, margin: 5, gap: 2 },
        thermal80: { paper: 'roll', width: 72, height: 33 },
        thermal58: { paper: 'roll', width: 48, height: 33 },
        label40: { paper: 'roll', width: 40, height: 30 },
        label50: { paper: 'roll', width: 50, height: 30 },
        label60: { paper: 'roll', width: 60, height: 40 },
                    cloth38: { paper: 'roll', width: 38, height: 25 },
        cloth50: { paper: 'roll', width: 50, height: 30 },
        cloth60: { paper: 'roll', width: 60, height: 40 },
        cloth75: { paper: 'roll', width: 75, height: 50 },
        jewel25: { paper: 'roll', width: 25, height: 15 },
        jewel30: { paper: 'roll', width: 30, height: 15 },
        jewelrat: { paper: 'roll', width: 40, height: 12 },
        skin40: { paper: 'roll', width: 40, height: 30 },
        skin50: { paper: 'roll', width: 50, height: 50 },
        skin60: { paper: 'roll', width: 60, height: 40 },
        skin80: { paper: 'roll', width: 80, height: 50 },
        grocery50: { paper: 'roll', width: 50, height: 30 },
        grocery60: { paper: 'roll', width: 60, height: 40 },
        pharma40: { paper: 'roll', width: 40, height: 25 },
        pharma50: { paper: 'roll', width: 50, height: 30 },
        bakery50: { paper: 'roll', width: 50, height: 40 },
        food60: { paper: 'roll', width: 60, height: 40 },
        foot50: { paper: 'roll', width: 50, height: 30 },
        foot75: { paper: 'roll', width: 75, height: 50 },
        elec60: { paper: 'roll', width: 60, height: 40 },
        elec100: { paper: 'roll', width: 100, height: 60 },
        ship100: { paper: 'roll', width: 100, height: 75 },
        ship100150: { paper: 'roll', width: 100, height: 150 },
        stat38: { paper: 'roll', width: 38, height: 25 },
        toy50: { paper: 'roll', width: 50, height: 35 },
        a4cloth: { paper: 'a4', width: 63, height: 33 },
        a4skin: { paper: 'a4', width: 48, height: 25 },
        dumbbell: { paper: 'roll', width: 100, height: 15 },
        dumbbellmrp: { paper: 'roll', width: 100, height: 14.3 }
    };
    function capacityText(g) {
        return g.columns + ' ' + t('lang_sl_columns', 'columns') + ' × ' + g.rows + ' ' + t('lang_sl_rows', 'rows') + ' · ' + g.capacity + ' ' + t('lang_sl_per_sheet', 'labels per A4 sheet');
    }
    function choiceCards() {
        [['sl-paper', 'sl-paper-cards'], ['sl-preset', 'sl-size-cards']].forEach(function (pair) {
            var host = $('#' + pair[1]);
            if (!host.children().length) $('#' + pair[0] + ' option').each(function () {
                var value = this.value, card = $('<button type="button" class="sl-choice">').attr('data-value', value);
                if (pair[0] === 'sl-paper') card.append($('<i aria-hidden="true" class="feather">').addClass(value === 'roll' ? 'icon-printer' : 'icon-file-text'), ' ');
                card.append($('<span>').html($(this).html()));
                if (pair[0] === 'sl-preset' && presets[value]?.paper === 'a4') card.append($('<small>').text(capacityText(geometry(Object.assign({ start: 1 }, presets[value])))));
                card.on('click', function () { $('#' + pair[0]).val(value).trigger('change'); });
                host.append(card);
            });
            host.children().each(function () {
                var value = $(this).attr('data-value');
                $(this).attr('aria-pressed', String($('#' + pair[0]).val() === value));
                if (pair[0] === 'sl-preset') $(this).prop('hidden', value !== 'custom' && presets[value]?.paper !== $('#sl-paper').val());
            });
        });
    }
    function printPlan(entries, result, from, s, g) {
        var repeated = entries.some(function (e) { return e.copies > 1; });
        $('#sl-plan-mode').text(entries.length + ' ' + t('lang_sl_products_count', 'products') + ' · ' + (repeated ? t('lang_sl_repeated', 'Repeated labels') : t('lang_sl_one_each', 'One label per selected product')));
        var host = $('#sl-plan-products').empty();
        entries.forEach(function (e) {
            var input = $('<input type="number" class="sl-input" min="1" max="999">').val(e.copies).attr('aria-label', t('lang_print_copies', 'Copies') + ' ' + e.item.name);
            input.on('change', function () { e.copies = Number(this.value); $('#sl-from').val(1); state.page = 0; refresh(); });
            host.append($('<label class="sl-plan-row">').append($('<span>').text(e.item.name), input));
        });
        $('#sl-plan-batch').text(t('lang_sl_this_batch', 'This print batch') + ': ' + result.amount + ' / ' + result.total + ' ' + t('lang_sl_labels_count', 'labels') + ' · ' + from + '–' + (from + result.amount - 1) + ' · ' + result.pages + ' ' + (s.paper === 'a4' ? t('lang_sl_sheets', 'A4 sheets') : t('lang_sl_roll_labels', 'individual roll labels')));
        if (s.paper === 'a4') $('#sl-plan-batch').append($('<small style="display:block">').text(capacityText(g)));
    }
    function refresh() {
        var rawRoll = $('#sl-paper').val() === 'roll' && $('#sl-print-method').val() === 'thermal';
        $('#sl-cut-field').prop('hidden', !rawRoll);
        $('#sl-driver-cut-help').prop('hidden', rawRoll || $('#sl-paper').val() !== 'roll');
        var curPreset = $('#sl-preset').val(); var matched = (presets[curPreset] && ['paper','width','height','margin','gap'].every(function (field) { return presets[curPreset][field] === undefined || String(presets[curPreset][field]) === String($('#sl-' + field).val()); })) ? curPreset : Object.keys(presets).find(function (key) {
            return ['paper', 'width', 'height', 'margin', 'gap'].every(function (field) {
                return presets[key][field] === undefined || String(presets[key][field]) === String($('#sl-' + field).val());
            });
        });
        $('#sl-preset').val(matched || 'custom');
        choiceCards();
        selectedCount();
        if (!$('#view_print_lable').hasClass('show')) return;
        $('#sl-a4-settings').prop('hidden', $('#sl-paper').val() !== 'a4');
        $('#sl-qr-options').prop('hidden', $('#sl-code-kind').val() !== 'qr');
        $('#sl-qr-custom-field').prop('hidden', $('#sl-qr-source').val() !== 'custom');
        $('#sl-photo-options').prop('hidden', !$('#sl-photo').is(':checked'));
        $('#sl-bar-text,#barcodeLabelType').prop('disabled', !$('#sl-show-barcode').is(':checked'));
        $('#sl-status').empty();
        if (state.loadError) return error(state.loadError);
        var entries = chosen();
        var selectionKey = JSON.stringify(entries.map(function (e) { return [String(e.item._id), e.copies]; }));
        if (state.batchSelection !== selectionKey) {
            state.batchSelection = selectionKey; state.manualBatch = false;
            $('#sl-from').val(1);
        }
        if (!state.manualBatch) {
            try { $('#sl-batch').val(Math.min(2000, Math.max(1, count(entries) - Number($('#sl-from').val()) + 1))); } catch (_) { /* Validation below reports invalid copies. */ }
        }
        if (!entries.length) {
            $('#sl-sample,#sl-preview,#sl-print-sample').empty();
            $('#sl-summary').text(t('lang_select_products_to_print', 'Select products to print.'));
            error(Error(t('lang_select_products_to_print', 'Select products to print.'))); return;
        }
        try {
            var s = settings(), g = geometry(s), amount = Number($('#sl-batch').val()), from = Number($('#sl-from').val());
            $('#sl-capacity').text(s.paper === 'a4' ? capacityText(g) : t('lang_label_roll_one_label_per_page', 'Label roll · one label per page'));
            $('#sl-start').attr('max', g.capacity); $('#sl-dimensions').text(s.width + ' × ' + s.height + ' mm');
            try { root.localStorage.setItem('velzenix.shelf-label-layout', JSON.stringify({ paper: s.paper, width: s.width, height: s.height, margin: s.margin, gap: s.gap, start: s.start, guides: s.guides, codeKind: s.codeKind, qrSource: s.qrSource, qrCustom: s.qrCustom, qrSize: s.qrSize, photo: s.photo, photoSide: s.photoSide, photoWidth: s.photoWidth, barcode: s.barcode, barText: s.barText, shop: !!s.shop, date: s.date, mrp: s.mrp, pricePrefix: s.pricePrefix, xSku: s.xSku, xCategory: s.xCategory, xSize: s.xSize, xUnit: s.xUnit, xRack: s.xRack, xBatch: s.xBatch, xVendor: s.xVendor, xOffer: s.xOffer, xTax: s.xTax, xCustom: s.xCustom, mfg: s.mfg, exp: s.exp,
                design: { nameSize: s.nameSize, priceSize: s.priceSize, shopSize: s.shopSize, footSize: s.footSize, nameBold: s.nameBold, priceBold: s.priceBold, shopBold: s.shopBold, footBold: s.footBold, font: s.font, fontSize: s.fontSize, align: s.align, ink: s.ink, background: s.background, format: s.format, barWidth: s.barWidth, barHeight: s.barHeight, barMargin: s.barMargin, textMargin: s.textMargin, top: s.top, bottom: s.bottom, left: s.left, right: s.right, fontOptions: s.fontOptions } })); } catch (_) { /* Optional storage. */ }
            if (state.step === 1) {
                var sampleGeometry = geometry(Object.assign({}, s, { paper: 'roll' }));
                try { mountPreview('#sl-sample', [entries[0].item], Object.assign({}, s, { paper: 'roll', previewPaper: s.paper }), sampleGeometry); }
                catch (e) { $('#sl-sample').empty().append($('<p class="sl-muted">').text(e.message || String(e))); }
            }
            if (state.step < 2) return;
            var batchError = null;
            try { slots(entries, g, 0, from, amount); } catch (e) { batchError = e; }
            // A test label remains available while the batch quantity is being edited.
            if (batchError) { slots(entries, g, 0, from, 1); amount = 1; }
            var pages = Math.ceil((g.start - 1 + Math.min(amount, count(entries) - from + 1)) / g.capacity);
            state.page = Math.max(0, Math.min(state.page, pages - 1));
            var result = slots(entries, g, state.page, from, amount);
            if (state.step === 2) mountPreview('#sl-preview', result.cells, s, g);
            if (state.step === 3) mountPreview('#sl-print-sample', result.cells, s, g);
            $('#sl-summary').text(entries.length + ' ' + t('lang_sl_products_count', 'products') + ' · ' + result.amount + ' / ' + result.total + ' ' + t('lang_sl_labels_count', 'labels') + ' · ' + result.pages + ' ' + t('lang_sl_pages_count', 'pages'));
            $('#sl-layout-summary').text(s.paper === 'a4' ? g.columns + ' × ' + g.rows + ' · A4' : s.width + ' × ' + s.height + ' mm');
            $('#sl-page').text((state.page + 1) + ' / ' + result.pages);
            $('#sl-prev').prop('disabled', state.page === 0); $('#sl-next').prop('disabled', state.page === result.pages - 1);
            $('#sl-job-paper').text(s.paper === 'a4' ? 'A4 · 210 × 297 mm' : s.width + ' × ' + s.height + ' mm');
            $('#sl-job-total').text(result.amount); $('#sl-job-pages').text(result.pages);
            printPlan(entries, result, from, s, g);
            var busy = !!(state.loading || state.printing);
            $('#sl-test').prop('disabled', busy);
            $('#sl-print').prop('disabled', busy || !!batchError);
            if (state.loading) $('#sl-status').text(t('lang_sl_wait_loading', 'Wait for products to finish loading.'));
            else if (state.printing) $('#sl-status').text(t('lang_sl_sending', 'Sending labels to the printer. Please wait.'));
            else if (batchError) $('#sl-status').text(batchError.message);
        } catch (e) { error(e); }
    }
    function setStep(step) {
        if (step < 0 || step > 3 || step > state.furthestStep + 1) return;
        if (step > 0 && (!chosen().length || state.loading || state.loadError)) return;
        if (step >= 2) {
            try {
                var s = settings(), g = geometry(s), entries = chosen();
                // Validate every selected item, including later pages; never hide a print failure behind a good first sheet.
                entries.forEach(function (e) {
                    if (!Number.isFinite(e.item.label_price)) throw Error(e.item.name + ': ' + (e.item.label_price_error || t('lang_sl_fixed_price', 'A fixed price is required.')));
                    if (s.codeKind === 'qr') label(root.document, e.item, s, root.JsBarcode);
                    if (s.codeKind === 'barcode' && e.item.barcode_id) {
                        try { root.JsBarcode({}, String(e.item.barcode_id), { format: s.format }); }
                        catch (_) { throw Error(e.item.name + ': ' + t('lang_sl_barcode_format', 'The barcode does not match this format. Choose another format or switch off Show barcode.')); }
                    }
                });
                slots(entries, g, 0, Number($('#sl-from').val()), Number($('#sl-batch').val()));
            } catch (e) { error(e); return; }
        }
        state.step = step;
        state.furthestStep = Math.max(state.furthestStep, step);
        $('[data-sl-panel]').each(function () { this.hidden = Number(this.getAttribute('data-sl-panel')) !== step; });
        $('[data-sl-step]').removeAttr('aria-current').filter('[data-sl-step="' + step + '"]').attr('aria-current', 'step');
        $('#sl-back').prop('hidden', step === 0); $('#sl-print').prop('hidden', step !== 3); $('#sl-next-step').prop('hidden', step === 3)
            .text([t('lang_sl_choose_layout', 'Choose layout →'), t('lang_sl_preview_labels', 'Preview labels →'), t('lang_sl_print_settings', 'Print settings →')][step] || '');
        $('#view_print_lable .sl-body').scrollTop(0); refresh();
    }
    function renderRows() {
        var body = $('#sl-products').empty(), current = state.entries.filter(function (e) { return state.viewIds.includes(String(e.item._id)); });
        current.forEach(function (e, index) {
            var row = $('<div class="sl-product-row">'), checked = $('<input type="checkbox">').prop('checked', e.selected).attr('aria-label', t('lang_select', 'Select') + ' ' + e.item.name);
            checked.attr('id', 'sl-product-select-' + index);
            checked.on('change', function () { cancelBulk(); e.selected = this.checked; state.page = 0; state.furthestStep = 0; refresh(); });
            var name = $('<label>').attr('for', checked.attr('id')).css({ margin: 0, cursor: 'pointer' }).text(e.item.name).append($('<small>').text(e.item.barcode_id || t('lang_sl_no_barcode', 'No barcode')));
            row.css('cursor', 'pointer').on('click', function (event) {
                if ($(event.target).closest('input,label,button,a,select,textarea').length) return;
                checked.prop('checked', !checked.prop('checked')).trigger('change');
            });
            var money = Number.isFinite(e.item.label_price) ? (root.VelzenixPro.local.get('currencySign') || '') + ' ' + e.item.label_price.toFixed(e.item.label_currency_digits ?? 2) : '—';
            var copies = $('<input type="number" min="1" max="999" class="sl-input">').val(e.copies).attr('aria-label', t('lang_print_copies', 'Copies') + ' ' + e.item.name);
            copies.on('change', function () { e.copies = Number(this.value); state.page = 0; state.furthestStep = 0; refresh(); });
            row.append(checked, name, $('<div class="sl-product-price">').text(money), copies); body.append(row);
        });
        if (!current.length) body.append($('<div class="sl-empty">').text(state.loading ? t('lang_sl_loading_products', 'Loading products…') : t('lang_sl_no_matches', 'No matching products.')));
        $('#sl-listed').text(state.productPage + ' / ' + state.totalPages + ' · ' + state.total + ' ' + t('lang_sl_products_count', 'products'));
        $('#sl-product-prev').prop('disabled', state.loading || state.productPage <= 1); $('#sl-product-next').prop('disabled', state.loading || state.productPage >= state.totalPages);
        $('#sl-product-note').text(t('lang_sl_none_automatic', 'Click a product row or checkbox to select or deselect it.'));
        refresh();
    }
    function request(params) {
        return new Promise(function (resolve, reject) {
            root.VelzenixPro.get(params, function (r) { if (r && r.type === 'success') resolve(r.data); else reject(Error(r?.message || t('lang_sl_load_failed', 'Could not load product prices.'))); }, function () { reject(Error(t('lang_sl_load_failed', 'Could not load product prices.'))); });
        });
    }
    function remember(items, selected) {
        return items.map(function (item) {
            var existing = state.byId.get(String(item._id));
            if (existing) { existing.item = item; if (selected !== undefined) existing.selected = selected; return existing; }
            var entry = { item: item, selected: selected === true, copies: 1 }; state.entries.push(entry); state.byId.set(String(item._id), entry); return entry;
        });
    }
    function cancelBulk() {
        if (!state.bulkLoading) return;
        state.token++; state.bulkLoading = false; state.loading = false; state.completeKey = null;
        $('#sl-all').prop('disabled', false);
    }
    async function loadPage(page) {
        var token = ++state.token; state.loading = true; state.bulkLoading = false; state.loadError = null;
        state.productPage = page; renderRows();
        try {
            var data = await request({ url: 'items', data: { page: page, limit: 30, filters: JSON.stringify(filters()), label_pricing: 'true', _: Date.now() } });
            if (state.token !== token) return;
            var current = remember(data.list || []);
            state.viewIds = current.map(function (e) { return String(e.item._id); });
            state.total = Number(data.total) || 0; state.totalPages = Math.max(1, Number(data.total_pages) || 1);
        } catch (e) { if (state.token === token) state.loadError = e; }
        finally { if (state.token === token) { state.loading = false; renderRows(); } }
    }
    async function loadAll() {
        if (state.loading) return;
        var token = ++state.token, query = filters(), key = JSON.stringify(query), loaded = [], expectedTotal;
        state.loading = true; state.bulkLoading = true; state.loadError = null; selectedCount();
        $('#sl-clear').prop('disabled', false);
        try {
            for (var page = 1, last = 1; page <= last; page++) {
                var data = await request({ url: 'items', data: { page: page, limit: 100, filters: key, label_pricing: 'true', _: Date.now() } });
                if (state.token !== token) return;
                if (expectedTotal === undefined) expectedTotal = Number(data.total);
                if (Number(data.total) !== expectedTotal) throw Error(t('lang_sl_catalogue_changed', 'The catalogue changed while loading. Reload before printing.'));
                last = Number(data.total_pages) || 1; loaded = loaded.concat(data.list || []);
                $('#sl-product-note').text(t('lang_sl_loading_products', 'Loading products…') + ' ' + loaded.length + ' / ' + expectedTotal);
                if (loaded.length > 100000) throw Error(t('lang_sl_narrow_filter', 'Too many products. Narrow the Items filter before printing.'));
            }
            if (loaded.length !== expectedTotal || new Set(loaded.map(function (item) { return String(item._id); })).size !== loaded.length) throw Error(t('lang_sl_catalogue_changed', 'The catalogue changed while loading. Reload before printing.'));
            remember(loaded, true); state.completeKey = key; state.total = expectedTotal; state.furthestStep = 0;
        } catch (e) { if (state.token === token) state.loadError = e; }
        finally { if (state.token === token) { state.loading = false; state.bulkLoading = false; renderRows(); } }
    }
    function clear() {
        cancelBulk(); state.entries.forEach(function (e) { e.selected = false; }); state.page = 0; state.furthestStep = 0; state.loadError = null;
        setStep(0); renderRows();
    }
    function open(id) {
        state.token++; state.entries = []; state.byId = new Map(); state.viewIds = []; state.step = 0; state.furthestStep = 0; state.page = 0; state.loading = false; state.bulkLoading = false; state.loadError = null; state.completeKey = null;
        state.total = 0; state.totalPages = 1; state.productPage = 1;
        // The wizard owns its visible search/category filters. Tenant scope remains enforced by the Items API.
        state.filters = {};
        $('#sl-search').val(''); $('#sl-category').val(''); $('#sl-from').val(1); $('#sl-batch').val(1); state.manualBatch = false; state.batchSelection = null; $('#sl-copies').val(1);
        $('#sl-paper').val('roll'); $('#sl-width').val(72); $('#sl-height').val(33); $('#sl-start').val(1);
        try {
            var saved = JSON.parse(root.localStorage.getItem('velzenix.shelf-label-layout') || 'null');
            if (saved) {
                if (['a4', 'roll'].includes(saved.paper)) $('#sl-paper').val(saved.paper);
                ['width', 'height', 'margin', 'gap', 'start'].forEach(function (key) { if (Number.isFinite(saved[key])) $('#sl-' + key).val(saved[key]); });
                ['guides', 'date', 'mrp', 'shop'].forEach(function (key) { if (typeof saved[key] === 'boolean') $('#sl-' + key).prop('checked', saved[key]); });
                ['mfg', 'exp'].forEach(function (key) { if (typeof saved[key] === 'boolean') $('#' + key + '_checkbox').prop('checked', saved[key]); });
                $('#sl-code-kind').val(saved.codeKind || (saved.barcode === false ? 'none' : 'barcode'));
                $('#sl-photo').prop('checked', !!saved.photo);
                Object.entries({pricePrefix:'sl-price-prefix',qrSource:'sl-qr-source',qrCustom:'sl-qr-custom',qrSize:'sl-qr-size',photoSide:'sl-photo-side',photoWidth:'sl-photo-width'}).forEach(function (pair) { if (saved[pair[0]] !== undefined) $('#' + pair[1]).val(saved[pair[0]]); });
                if (typeof saved.barcode === 'boolean') $('#sl-show-barcode').prop('checked', saved.barcode);
                if (typeof saved.barText === 'boolean') $('#sl-bar-text').prop('checked', saved.barText);
                if (saved.design) {
                    var d = saved.design;
                    ['name', 'price', 'shop', 'foot'].forEach(function (key) {
                        var scale = {name: 1.35, price: 2.6, shop: .75, foot: .75}[key];
                        $('#sl-' + key + '-size').val(d[key + 'Size'] ?? Math.round((d.fontSize || 12) * scale * 10) / 10);
                        $('#sl-' + key + '-bold').prop('checked', d[key + 'Bold'] ?? (key === 'name' || key === 'price' || (d.fontOptions || '').includes('bold')));
                    });
                    Object.entries({ font: 'font', fontSize: 'bar-fontSize', ink: 'line-color', background: 'background-color', format: 'barcodeLabelType', barWidth: 'bar-width', barHeight: 'bar-height', barMargin: 'bar-margin', textMargin: 'bar-text-margin', top: 'margin_top', bottom: 'margin_bottom', left: 'margin_left', right: 'margin_right' }).forEach(function (pair) { if (d[pair[0]] !== undefined) $('#' + pair[1]).val(d[pair[0]]); });
                    if (['left', 'center', 'right'].includes(d.align)) $('.text-align').removeClass('btn-primary').filter('[value="' + d.align + '"]').addClass('btn-primary');
                    $('.font-option').each(function () { $(this).toggleClass('btn-primary', typeof d.fontOptions === 'string' && d.fontOptions.split(' ').includes(this.value)); });
                }
            }
        } catch (_) { /* Use current controls if storage is unavailable. */ }
        $('#document_width').val(Number($('#sl-width').val()) / 25.4); $('#document_height').val(Number($('#sl-height').val()) / 25.4);
        $('#view_print_lable').modal('show'); setStep(0); renderRows(); loadPrinters();
        var scopeToken = state.token;
        root.VelzenixPro.get({ url: 'categories/getCategoryAjaxList', data: 'query=&_=' + Date.now() }, function (response) {
            if (!$('#view_print_lable').hasClass('show') || !response) return;
            var category = $('#sl-category').val(); $('#sl-category option:not(:first)').remove();
            (response.suggestions || []).forEach(function (item) { $('#sl-category').append($('<option>').val(item.id).text(item.name || item.value)); });
            $('#sl-category').val(category || '');
        });
        if (!id) { loadPage(1); return; }
        state.loading = true; renderRows();
        request({ url: 'items/' + id, data: { label_pricing: 'true', _: Date.now() } }).then(function (item) {
            if (state.token !== scopeToken) return;
            remember([item], true); state.viewIds = [String(item._id)]; state.total = 1; state.loading = false; renderRows();
        }).catch(function (e) { if (state.token === scopeToken) { state.loading = false; state.loadError = e; refresh(); } });
    }
    async function print(test) {
        if (state.printing) return false;
        try {
            if (state.step !== 3) throw Error(t('lang_sl_review_first', 'Review the labels before printing.'));
            if (state.loading) throw Error(t('lang_sl_wait_loading', 'Wait for products to finish loading.'));
            if (state.loadError) throw state.loadError;
            var s = settings(), g = geometry(s), entries = chosen(), from = Number($('#sl-from').val()), amount = test ? 1 : Number($('#sl-batch').val());
            if (s.photo) {
                state.printing = true; $('#sl-print,#sl-test').prop('disabled', true);
                var photos = new Map();
                entries = await Promise.all(entries.map(async function (entry) {
                    var item = Object.assign({}, entry.item);
                    if (item.image) {
                        if (!photos.has(item.image)) photos.set(item.image, (async function (source) {
                            try {
                                var url = new URL(source, root.document.baseURI);
                                if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(url.href)) return url.href;
                                if (!['http:', 'https:'].includes(url.protocol)) return '';
                                var response = await root.fetch(url.href, { signal: AbortSignal.timeout(10000) });
                                if (!response.ok) return '';
                                var blob = await response.blob();
                                if (!/^image\/(png|jpeg|webp|gif)$/.test(blob.type) || blob.size > 10000000) return '';
                                return await new Promise(function (resolve) { var reader = new root.FileReader(); reader.onload = function () { resolve(reader.result); }; reader.onerror = function () { resolve(''); }; reader.readAsDataURL(blob); });
                            } catch (_) { return ''; }
                        })(item.image));
                        item.image = await photos.get(item.image);
                    }
                    return Object.assign({}, entry, {item:item});
                }));
            }
            var first = slots(entries, g, 0, from, amount), html = '';
            for (var i = 0; i < first.pages; i++) html += sheet(root.document, slots(entries, g, i, from, amount).cells, s, root.JsBarcode).outerHTML;
            var printer = root.electronAPI && root.electronAPI.printer;
            if (printer && printer.print) {
                var name = $('#sl-printer').val();
                if (!name) throw Error('Choose a shelf-label printer.');
                var thermal = $('#sl-print-method').val() === 'thermal';
                var cutMode = $('#sl-cut-mode').val() || 'each';
                if (thermal && (s.paper !== 'roll' || s.width > 72)) throw Error('For the 80 mm receipt printer, choose Label roll and a label width of 72 mm or less.');
                state.printing = true;
                $('#sl-print,#sl-test').prop('disabled', true);
                $('#sl-status').text('Sending labels to printer…');
                var documents = thermal ? Array.from({ length: first.pages }, function (_, page) {
                    var labelHtml = sheet(root.document, slots(entries, g, page, from, amount).cells, s, root.JsBarcode).outerHTML;
                    return '<div class="rd-document" data-receipt-design="80" style="width:72mm;margin:0">' + labelHtml + '</div>';
                }) : [html];
                for (var job = 0; job < documents.length; job++) {
                    var result = await printer.print('<!doctype html><html><head><meta charset="utf-8"><style>' + css(s, g) + '</style></head><body>' + documents[job] + '</body></html>', {
                        printerName: name, pageSize: thermal ? '80mm' : { width: Math.round(g.width * 1000), height: Math.round(g.height * 1000) },
                        thermalRaster: thermal, cut: cutMode === 'each' || (cutMode === 'batch' && job === documents.length - 1), exactPageSize: true, silent: true, copies: 1, landscape: false,
                        printBackground: true, margins: { marginType: 'none' }
                    });
                    if (!result || !result.success) throw Error((result && result.error || 'Labels could not be sent to the printer.') +
                        (thermal ? ' ' + job + ' earlier label(s) were sent; check the printer before retrying.' : ''));
                }
                try { root.localStorage.setItem('velzenix.shelf-label-printer.' + s.paper, name); root.localStorage.setItem('velzenix.shelf-label-method.' + s.paper, thermal ? 'thermal' : 'driver'); } catch (_) {}
                $('#sl-status').text('Sent ' + first.amount + ' label(s) to ' + name + '. Check the printed output.');
            } else {
                if (typeof root.printJS !== 'function') throw Error(t('lang_sl_browser_unavailable', 'The browser print component is unavailable. Reload this page and try again.'));
                root.printJS({ printable: html, type: 'raw-html', style: css(s, g, true), scanStyles: false, documentTitle: t('lang_shelf_label_products', 'Shelf / product labels') });
            }
        } catch (e) { error(e); }
        finally {
            state.printing = false;
            var message = $('#sl-status').text();
            refresh();
            if (message) $('#sl-status').text(message);
        }
        return false;
    }
    async function loadPrinters(requestedMethod) {
        var printer = root.electronAPI && root.electronAPI.printer;
        var desktop = !!(printer && printer.print && printer.list);
        $('#sl-desktop-printer').prop('hidden', !desktop);
        $('#sl-browser-print-help').prop('hidden', desktop);
        var explicitMethod = ['thermal', 'driver'].includes(requestedMethod);
        $('#sl-print-method').val(explicitMethod ? requestedMethod : 'driver'); $('#sl-thermal-help').prop('hidden', requestedMethod !== 'thermal');
        if (!desktop) return;
        var paper = $('#sl-paper').val(), saved = '';
        try { saved = root.localStorage.getItem('velzenix.shelf-label-printer.' + paper) || ''; } catch (_) {}
        $('#sl-printer').empty().append($('<option>').val('').text(VelzenixPro.i18n.t('lang_choose_a_printer', 'Choose a printer')));
        try {
            var printers = await printer.list();
            if ($('#sl-paper').val() !== paper) return;
            printers.forEach(function (p) { $('#sl-printer').append($('<option>').val(p.name).text(p.displayName || p.name)); });
            if (printers.some(function (p) { return p.name === saved; })) $('#sl-printer').val(saved);
            try { if (!explicitMethod && paper === 'roll' && root.localStorage.getItem('velzenix.shelf-label-method.' + paper) === 'thermal') { $('#sl-print-method').val('thermal'); $('#sl-thermal-help').prop('hidden', false); } } catch (_) {}
            refresh();
        } catch (_) { $('#sl-status').text(VelzenixPro.i18n.t('lang_could_not_load_printers_check_the_connecti', 'Could not load printers. Check the connection and refresh printers.')); }
    }
    function init() {
        if (!root.jQuery || !root.document) return;
        $(root.document).on('click', '[data-sl-step]', function () { setStep(Number(this.getAttribute('data-sl-step'))); });
        $(root.document).on('click', '#sl-next-step', function () { setStep(state.step + 1); });
        $(root.document).on('click', '#sl-back', function () { setStep(state.step - 1); });
        $(root.document).on('input change', '#view_print_lable input:not(#sl-search):not(#sl-all):not(#sl-page-all):not(#sl-category):not(#sl-added),#view_print_lable select:not(#sl-category):not(#sl-added):not(#sl-preset),#view_print_lable textarea', function () {
            if (this.id === 'sl-batch') state.manualBatch = true;
            if (this.id === 'sl-width' || this.id === 'sl-height') { $('#document_width').val(Number($('#sl-width').val()) / 25.4); $('#document_height').val(Number($('#sl-height').val()) / 25.4); }
            if (state.step === 1) state.furthestStep = 1;
            state.page = 0; refresh();
            if (state.step === 1 && typeof root.newBarcode === 'function') root.newBarcode();
        });
        $(root.document).on('click', '#view_print_lable .text-align,#view_print_lable .font-option', function () {
            if ($(this).hasClass('text-align')) $('#view_print_lable .text-align').removeClass('btn-primary').filter(this).addClass('btn-primary');
            else $(this).toggleClass('btn-primary');
            state.furthestStep = 1;
            if (typeof root.newBarcode === 'function') root.newBarcode();
            refresh();
        });
        $(root.document).on('shown.bs.modal', '#view_print_lable', refresh);
        $(root.document).on('hidden.bs.modal', '#view_print_lable', function () { state.token++; state.loading = false; state.bulkLoading = false; clearTimeout(searchTimer); });
        $(root.document).on('change', '#sl-all', function () { if (this.checked) loadAll(); else clear(); });
        $(root.document).on('change', '#sl-page-all', function () { cancelBulk(); var selected = this.checked; state.entries.forEach(function (e) { if (state.viewIds.includes(String(e.item._id))) e.selected = selected; }); state.furthestStep = 0; renderRows(); });
        $(root.document).on('click', '#sl-clear', clear);
        $(root.document).on('click', '#sl-apply-copies', function () { var n = Number($('#sl-copies').val()); if (!Number.isInteger(n) || n < 1 || n > 999) return error(Error(t('lang_sl_valid_copies', 'Copies must be between 1 and 999.'))); chosen().forEach(function (e) { e.copies = n; }); state.furthestStep = 0; renderRows(); });
        $(root.document).on('input', '#sl-search', function () { cancelBulk(); clearTimeout(searchTimer); searchTimer = setTimeout(function () { state.completeKey = null; loadPage(1); }, 250); });
        $(root.document).on('keydown', '#sl-search', function (e) { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(searchTimer); loadPage(1); } });
        $(root.document).on('change', '#sl-category,#sl-added', function () { cancelBulk(); state.completeKey = null; loadPage(1); });
        $(root.document).on('click', '#sl-product-prev,#sl-product-next', function () { loadPage(state.productPage + (this.id === 'sl-product-next' ? 1 : -1)); });
        $(root.document).on('click', '#sl-prev,#sl-next', function () { state.page += this.id === 'sl-next' ? 1 : -1; refresh(); });
        $(root.document).on('click', '#sl-test', function () { print(true); });
        $(root.document).on('click', '#sl-print', function () { print(false); });
        $(root.document).on('change', '#sl-paper', function () { $('#sl-preset').val(this.value === 'a4' ? 'a4' : 'thermal80').trigger('change'); loadPrinters(); });
        $(root.document).on('click', '#sl-one-each', function () { chosen().forEach(function (e) { e.copies = 1; }); $('#sl-from').val(1); state.page = 0; renderRows(); });
        $(root.document).on('click', '#sl-edit-products', function () { setStep(0); renderRows(); });
        $(root.document).on('change', '#sl-preset', function () {
            var preset = presets[this.value];
            if (!preset) { choiceCards(); $('#sl-width').trigger('focus'); return; }
            ['paper', 'width', 'height', 'margin', 'gap'].forEach(function (field) { if (preset[field] !== undefined) $('#sl-' + field).val(preset[field]); });
            $('#sl-start').val(1);
            $('#document_width').val(preset.width / 25.4); $('#document_height').val(preset.height / 25.4);
            state.page = 0; state.furthestStep = 1;
            refresh();
        });
        $(root.document).on('click', '#sl-refresh-printers', loadPrinters);
        $(root.document).on('change', '#sl-code-kind', function () { $('#sl-show-barcode').prop('checked', this.value === 'barcode'); refresh(); });
        $(root.document).on('change', '#sl-show-barcode', function () { $('#sl-code-kind').val(this.checked ? 'barcode' : 'none'); refresh(); });
        $(root.document).on('change', '#sl-print-method', function () { $('#sl-thermal-help').prop('hidden', this.value !== 'thermal'); try { root.localStorage.setItem('velzenix.shelf-label-method.' + $('#sl-paper').val(), this.value); } catch (_) {} refresh(); });
        $(root).on('resize', function () { if (state.step > 0) refresh(); });
    }
    init();
    return { geometry: geometry, count: count, slots: slots, css: css, label: label, sheet: sheet, open: open, print: print, refresh: refresh };
});

;(function(){var t=setInterval(function(){var c=document.querySelector("#sl-x-size");if(c&&!document.getElementById("sl-manual-size")){var sel=document.createElement("select");sel.id="sl-manual-size";sel.className="sl-manual-size-interval form-control";sel.innerHTML="<option value=\"\">Size: none</option>"+["S","M","L","XL","XXL","XXXL","Free Size"].map(function(z){return "<option>"+z+"</option>";}).join("");c.parentElement.appendChild(sel);}},800);})();





