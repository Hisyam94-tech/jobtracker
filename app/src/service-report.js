import {escapeHtml as e} from './ui.js';
import {discountOf, orderTotal} from './charges.js';

const amount = value => Number(value).toFixed(2);
const lines = value => e(value).replace(/\n/g, '<br>');
const day = value => value ? new Date(value + 'T00:00:00').toLocaleDateString('en-GB', {day: '2-digit', month: 'short', year: 'numeric'}) : '';
function clock(value) {
    const match = /^(\d{2}):(\d{2})/.exec(value || '');
    if (!match) return '';
    const hour = Number(match[1]);
    return `${String(hour % 12 || 12).padStart(2, '0')}:${match[2]}${hour < 12 ? 'AM' : 'PM'}`;
}
const pair = (label, value) => value ? `<div class="pair"><b>${label}:</b><span>${lines(value)}</span></div>` : '';

export function serviceReportHtml(order, company, {customer = null, photos = [], signatures = {}} = {}) {
    const details = company.report_details || {}, service = order.service || {};
    const logo = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(details.logo || '') ? details.logo : '';
    const items = order.components_changed.map(item => {
        const cost = Number(item.cost);
        if (!Number.isFinite(cost) || cost < 0) throw new Error('A component has an invalid cost. Update the order first.');
        return {name: item.name, qty: item.qty ?? 1, unit: item.unit_price ?? cost, cost};
    });
    const discount = discountOf(order);
    if (discount) items.push({name: 'Discount', qty: 1, unit: -discount, cost: -discount});
    const rows = items.map((item, index) => `<tr><td class="num">${index + 1}</td><td>${e(item.name)}</td><td class="num">${e(item.qty)}</td><td class="money">${amount(item.unit)}</td><td class="money">${amount(item.cost)}</td></tr>`).join('');
    const duration = [clock(service.job_start), clock(service.job_end)].filter(Boolean).join(' - ');
    const bank = [details.bank_name, details.bank_account_name, details.bank_account_number].filter(Boolean);
    const shots = photos.filter(photo => !photo.src || /^data:image\/jpeg;base64,/.test(photo.src));
    const picture = (key, kind) => /^data:image\/jpeg;base64,/.test(signatures[key] || '') ? `<img class="${kind}" src="${signatures[key]}" alt="">` : '';
    const signedOn = key => service.signatures?.[key]?.signed_at ? `<br>Signed ${e(new Date(service.signatures[key].signed_at).toLocaleDateString('en-GB', {day: '2-digit', month: 'short', year: 'numeric'}))}` : '';
    // The company's saved signature and stamp; a job's own technician signature wins.
    const stored = (key, kind) => /^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(details[key] || '') ? `<img class="${kind}" src="${details[key]}" alt="">` : '';
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Service report ${e(order.order_number)}</title><style>
*{box-sizing:border-box}body{margin:0;background:#d6d8db;padding:24px;font:12px/1.55 Arial,sans-serif;color:#111}.page{max-width:760px;margin:auto;background:#fff;padding:28px 32px;overflow-wrap:anywhere}
.head{display:flex;justify-content:space-between;align-items:flex-end;gap:20px;margin-bottom:12px}.head img{max-width:260px;max-height:110px}.company{margin-left:auto;text-align:right}.number{font-size:13px}.number b{color:#c62828;font-size:17px}.registration{font-size:10px}h1{font-size:20px;margin:0;text-transform:uppercase}.subtitle{font-style:italic;color:#555;border-top:1px solid #ddd;margin:2px 0 6px}.company p{margin:2px 0}
h2{background:#e0e1e3;text-align:center;font-size:12px;text-transform:uppercase;margin:14px -32px 12px;padding:5px}
.details{display:grid;grid-template-columns:1fr 1fr;gap:8px 24px}.pair{display:grid;grid-template-columns:112px 1fr;gap:6px;margin-bottom:6px}.pair b{text-align:right}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #777;padding:5px 8px;vertical-align:top}th{text-align:center}.num{text-align:center;width:44px}.money{text-align:right;white-space:nowrap;width:104px}.machine td{text-align:center}
.box{border:1px solid #777;padding:10px 12px;margin-top:12px;min-height:90px}.box b{display:block;margin-bottom:8px}
.grand-total{display:flex;justify-content:flex-end;gap:24px;font-weight:bold;font-size:13px;padding:7px 8px}
.certify{max-width:260px;margin:10px 0 0}.signatures{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:14px}.ink{height:80px;display:flex;align-items:flex-end;gap:10px;border-bottom:1px solid #777;margin-bottom:4px}.ink img{min-width:0;max-height:76px;object-fit:contain}.ink .sign{max-width:65%}.ink .stamp{max-width:45%}
.remarks{max-width:330px;border:1px solid #ddd;padding:10px 12px;margin-top:22px}.remarks p{margin:8px 0 0}
.photos{display:grid;grid-template-columns:1fr 1fr;gap:12px}.photos figure{margin:0;border:1px solid #777;padding:8px;break-inside:avoid}.photos img{display:block;width:100%;height:210px;object-fit:contain;margin-bottom:6px}
@media screen and (max-width:600px){body{padding:8px}.page{padding:16px 12px}h2{margin-left:-12px;margin-right:-12px}.head{flex-direction:column;align-items:stretch}.details{grid-template-columns:1fr}th,td{padding:4px}.money{width:auto}}
@media print{body{background:#fff;padding:0}.page{padding:12px}h2{margin-left:-12px;margin-right:-12px;-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body><main class="page">
<header class="head">${logo ? `<img src="${logo}" alt="">` : ''}<div class="company"><div class="number">No. SR: <b>${e(order.order_number)}</b></div>${details.registration_number ? `<div class="registration">${e(details.registration_number)}</div>` : ''}<h1>${e(company.name)}</h1>${details.subtitle ? `<div class="subtitle">${e(details.subtitle)}</div>` : ''}${company.address ? `<p><b>Add:</b> ${lines(company.address)}</p>` : ''}<p>${company.phone ? `<b>Tel:</b> ${e(company.phone)} ` : ''}${company.email ? `<b>Email:</b> ${e(company.email)}` : ''}</p></div></header>
<h2>Technical service report</h2>
<div class="details"><div>${pair('Customer', order.customer_name)}${pair('Address', order.customer_address)}${pair('Tel', order.phone)}</div><div>${pair('Date', day(order.date_received))}${pair('Job duration', duration)}${pair('Contact person', customer?.contact_person)}${pair('Contact phone', customer?.contact_phone)}</div></div>
<table class="machine" style="margin-top:10px"><thead><tr><th>Machine model</th><th>Serial no.</th><th>Warranty status</th><th>Purpose / request</th></tr></thead><tbody><tr><td>${e(order.device)}</td><td>${e(service.serial_number)}</td><td>${service.warranty === 'yes' ? 'YES' : 'NO'}</td><td>${lines(order.issue)}</td></tr></tbody></table>
<div class="box"><b>Diagnostic / recommendation:</b>${lines(service.diagnostic)}</div>
<h2>Movement of parts</h2>
<table><thead><tr><th>Item</th><th>Description</th><th>Qty</th><th>Unit price (RM)</th><th>Amount (RM)</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No charges recorded</td></tr>'}</tbody></table>
<div class="grand-total"><span>TOTAL</span><span>RM ${amount(orderTotal(order))}</span></div>
<p class="certify">Certified that the service has been satisfactory, complete and goods returned in good condition.</p>
<div class="signatures info-box"><div><div class="ink">${picture('customer', 'sign')}${picture('stamp', 'stamp')}</div>Customer's stamp &amp; signature${signedOn('customer')}</div><div><div class="ink">${picture('technician', 'sign') || stored('signature', 'sign')}${stored('stamp', 'stamp')}</div>Technician's signature<br><b>${e(service.technician_name)}</b>${service.technician_phone ? ` (${e(service.technician_phone)})` : ''}${signedOn('technician')}</div></div>
${details.remarks || bank.length ? `<div class="remarks info-box"><b>REMARKS</b>${details.remarks ? `<p>${lines(details.remarks)}</p>` : ''}${bank.length ? `<p>${bank.map(e).join('<br>')}</p>` : ''}</div>` : ''}
${shots.length ? `<h2>Photo evidence</h2><div class="photos">${shots.map(photo => `<figure class="info-box">${photo.src ? `<img src="${photo.src}" alt="">` : ''}<figcaption>${e(photo.caption)}</figcaption></figure>`).join('')}</div>` : ''}
</main></body></html>`;
}
