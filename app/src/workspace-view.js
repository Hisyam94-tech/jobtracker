// JobTracker's approved demo layout, using the authenticated application's data.
import {orderTotal, discountOf} from './charges.js';
import {escapeHtml as e, icon, iconButton, money, statusLabel} from './ui.js';

export const logo = '<img src="./src/assets/jobtracker.png?v=2" alt="" width="48" height="48">';
export function navigation(view, status = '') {
    const nav = (target, symbol, label, filter = '') => `<button data-action="navigate" data-view="${target}" data-status="${filter}" ${view === target ? 'aria-current="page"' : ''} title="${label}" aria-label="${label}">${icon(symbol)}<span>${label}</span></button>`;
    return `<aside class="sidebar"><a class="brand" href="./" aria-label="JobTracker home">${logo}<span>JobTracker</span></a><nav aria-label="Main navigation">${nav('home','home','Dashboard')}${nav('orders','orders','All Orders')}${nav('revenue','revenue','Revenue Analytics')}${nav('parts','parts','Spare Parts')}${nav('customers','user','Customers')}${nav('settings','settings','Company')}</nav><div class="sidebar-bottom"><button class="primary" data-action="new-order">${icon('plus')}New Order</button></div></aside><nav class="mobile-tab-bar" aria-label="Mobile navigation">${[['home','home','Home'],['orders','orders','Orders'],['add-menu','plus','Add'],['parts','parts','Parts'],['revenue','revenue','Revenue']].map(([target,symbol,label]) => `<button data-action="${target === 'add-menu' ? 'add-menu' : 'navigate'}" data-view="${target}" class="${target === 'add-menu' ? 'new-order-tab' : view === target ? 'active' : ''}" ${view === target ? 'aria-current="page"' : ''}><span class="tab-icon-wrap">${icon(symbol)}</span><span>${label}</span></button>`).join('')}</nav>`;
}
export const initials = name => String(name || '').trim().split(/\s+/).slice(0, 2).map(word => word[0] || '').join('').toUpperCase();
export function homeHtml(profile, role, company) {
    const name = profile?.display_name || 'Your profile';
    const hour = new Date().getHours();
    const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const value = key => `<span data-metric="${key}" aria-live="polite">&mdash;</span>`;
    const stat = (key, label, status) => `<button type="button" class="home-stat" data-action="navigate" data-view="orders" data-status="${status}"><b>${value(key)}</b><small>${label}</small></button>`;
    return `<section class="home-page"><h1 class="sr-only">Overview</h1><header class="home-heading home-profile-card"><button type="button" class="home-photo" data-action="edit-profile" aria-label="Change profile picture"><span aria-hidden="true">${e(initials(profile?.display_name) || '?')}</span></button><p class="home-greeting">${greeting},</p><h2>${e(name)}</h2><p class="home-company"><span class="home-role">${e(role)}</span> &middot; ${e(company)}</p><button type="button" class="secondary" data-action="edit-profile">Edit profile</button></header><div class="home-summary"><button type="button" class="home-revenue" data-action="navigate" data-view="revenue" data-status=""><small>Revenue this month</small><strong>${value('revenue')}</strong></button><div class="home-stats">${stat('inProgress','In progress','in-progress')}${stat('unpaid','Unpaid','Pending-Payment')}${stat('completed','Completed','completed')}</div><button type="button" class="home-total" data-action="navigate" data-view="orders" data-status="">${value('total')} orders in total</button></div></section>`;
}
export function listHtml(state) {
    const orders = state.view === 'orders';
    const filters = [['','All'],['in-progress','In Progress'],['completed','Completed'],['Pending-Payment','Pending Payment'],['cancelled','Cancelled']];
    return `<div class="records-heading"><h1>${orders ? 'Repair orders' : 'Spare parts'}</h1><button class="primary" data-action="${orders ? 'new-order' : 'new'}">${icon('plus')}${orders ? 'New order' : 'Add part'}</button></div>${orders ? `<div class="order-status-filters" role="group" aria-label="Order status">${filters.map(([value,label]) => `<button data-action="filter-status" data-status="${value}" aria-pressed="${state.status === value}">${label}</button>`).join('')}</div>` : ''}<form class="list-toolbar" data-form="search"><label class="search-field"><span class="sr-only">Search ${orders ? 'orders' : 'parts'}</span><input name="search" type="search" maxlength="60" value="${e(state.search)}" placeholder="${orders ? 'Search by order #, customer or device' : 'Search name, number or location'}"></label><button class="secondary" type="submit">Search</button>${iconButton('refresh','refresh','Refresh records')}</form><div class="list-panel"><div id="record-list" aria-live="polite"></div></div><div class="pagination"><span id="page-summary"></span><div><button class="secondary" data-action="previous" disabled>Previous</button><button class="secondary" data-action="next" disabled>Next</button></div></div>`;
}
// Orders show what has actually been charged.
const chargeTotal = row => orderTotal(row);
// Three dots that open the actions for one order.
const dots = row => `<button type="button" class="row-menu" data-action="row-menu" data-id="${e(row.id)}" aria-label="Actions for order ${e(row.order_number)}" aria-haspopup="dialog" title="Actions"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg></button>`;
const stockState = row => row.quantity <= 0 ? ['out', 'Out of stock'] : row.quantity <= row.min_quantity ? ['low', 'Low stock'] : ['in', 'In stock'];
// Phone parts list: change stock in place, with a warning for what needs restocking.
function partList(state) {
    const low = state.lowParts || [], short = low.filter(row => row.quantity <= row.min_quantity);
    const banner = short.length || state.lowOnly ? `<div class="stock-alert"><div><strong>${short.length} ${short.length === 1 ? 'part needs' : 'parts need'} restocking</strong><span>${e(short.map(row => row.part_name).join(', '))}</span></div><button type="button" data-action="low-stock">${state.lowOnly ? 'Show all' : 'View'}</button></div>` : '';
    const row = part => {
        const [level, word] = stockState(part), name = e(part.part_name), id = e(part.id);
        const step = (value, label, sign) => `<button type="button" data-action="stock" data-step="${value}" data-id="${id}" aria-label="${label} ${name}"${value < 0 && part.quantity <= 0 ? ' aria-disabled="true"' : ''}>${sign}</button>`;
        return `<div class="compact-item part-row"><button type="button" class="part-open" data-action="part-menu" data-id="${id}" aria-haspopup="dialog"><strong>${name}</strong><span>${e(part.part_number)} &middot; ${e(money(part.unit_price))}</span>${part.location ? `<span class="part-location">Location: ${e(part.location)}</span>` : ''}<small class="stock-${level}">${word} (min ${e(part.min_quantity)})</small></button><div class="stepper">${step(-1, 'Remove one', '&minus;')}<output class="part-quantity stock-${level}">${e(part.quantity)}</output>${step(1, 'Add one', '+')}</div></div>`;
    };
    return `${banner}<div class="part-card">${(state.lowOnly ? low : state.rows).map(row).join('')}</div>`;
}
export function rowsHtml(state, admin) {
    const orders = state.view === 'orders';
    if (!state.rows.length) return `<div class="empty">${icon(orders?'orders':'parts')}<h2>${state.search || state.status ? 'No matching records' : orders ? 'No orders yet' : 'No parts yet'}</h2><p>${state.search || state.status ? 'Try another search or status.' : orders ? 'Add your first order.' : 'Add your first part.'}</p></div>`;
    const actions = row => orders ? dots(row) : `<div class="row-actions">${iconButton('edit','edit','Edit part',`data-id="${e(row.id)}"`)}${admin?iconButton('delete','trash','Delete part',`data-id="${e(row.id)}"`):''}</div>`;
    const shortDate = value => value ? new Date(value + 'T12:00:00').toLocaleDateString('en-MY',{day:'numeric',month:'short'}) : '';
    const orderRow = row => `<div class="compact-item order-row"><button class="compact-order" data-action="detail" data-id="${e(row.id)}"><i class="order-dot status-${e(row.status)}" aria-hidden="true"></i><span class="order-copy"><strong>${e(row.customer_name)}</strong><span><span>${e(row.device)}</span>${row.issue ? ` &middot; ${e(row.issue)}` : ''}</span><small>${e([row.order_number, shortDate(row.date_received)].filter(Boolean).join(' \u00b7 '))}</small></span><span class="order-side"><strong>${e(money(chargeTotal(row)))}</strong><small>${e(statusLabel(row.status))}</small></span></button>${dots(row)}</div>`;
    const table = `<div class="table-scroll desktop-only"><table class="data-table"><thead><tr>${(orders?['Order #','Customer','Device','Status','Received','Total','Actions']:['Part #','Name','Category','Location','Stock','Unit price','Actions']).map(label=>`<th>${label}</th>`).join('')}</tr></thead><tbody>${state.rows.map(row=>`<tr>${orders?`<td class="mono">${e(row.order_number)}</td><td><button class="text-button" data-action="detail" data-id="${e(row.id)}">${e(row.customer_name)}</button><small>${e(row.phone)}</small></td><td>${e(row.device)}</td><td><span class="status status-${e(row.status)}">${e(statusLabel(row.status))}</span></td><td>${e(row.date_received)}</td><td>${e(money(chargeTotal(row)))}</td>`:`<td class="mono">${e(row.part_number)}</td><td><strong>${e(row.part_name)}</strong></td><td>${e(row.category)}</td><td>${e(row.location || '-')}</td><td class="${row.quantity<=row.min_quantity?'low-stock':''}">${e(row.quantity)}</td><td>${e(money(row.unit_price))}</td>`}<td>${actions(row)}</td></tr>`).join('')}</tbody></table></div>`;
    if (!orders) return `<div class="compact-list mobile-only part-list">${partList(state)}</div>${table}`;
    const mobile = state.rows.map(orderRow).join('');
    return `<div class="compact-list mobile-only order-rows">${mobile}</div>${table}`;
}
export function reportHtml(from, to) {
    const formatDate = value => new Date(value + 'T12:00:00').toLocaleDateString('en-MY',{day:'numeric',month:'short',year:'numeric'});
    return `<section class="revenue-page"><header class="revenue-heading"><div><h1 class="revenue-page-title">Revenue</h1></div><button class="revenue-orders" data-action="navigate" data-view="orders" data-status="completed" aria-label="View completed orders" title="View completed orders">${icon('orders')}</button></header><button class="period-selector" data-action="report-range" aria-haspopup="dialog"><span class="period-icon">${icon('calendar')}</span><span class="period-copy"><small>Reporting period</small><strong>${e(formatDate(from))} <span aria-hidden="true">&ndash;</span> ${e(formatDate(to))}</strong></span><span class="period-chevron" aria-hidden="true">&#8964;</span></button><div id="report-result" aria-live="polite"></div><p class="muted report-caption">Invoice charges for completed repairs, grouped by received date.</p></section>`;
}
export function summarizeRevenue(rows) {
    const days = new Map();
    let total = 0;
    const orders = rows.map(row => {
        if (!Array.isArray(row.components_changed)) throw new Error('A repair has invalid invoice charges. Correct it before viewing revenue.');
        const cents = row.components_changed.reduce((sum, part) => {
            const value = Number(part.cost);
            if (!Number.isFinite(value) || value < 0) throw new Error('A repair has an invalid charge. Correct it before viewing revenue.');
            return sum + Math.round(value * 100);
        },0);
        const net = Math.max(0, cents - Math.round(discountOf(row) * 100));
        total += net;
        days.set(row.date_received,(days.get(row.date_received)||0)+net);
        return {...row,cents:net};
    });
    return {total, days: [...days].sort(([a],[b])=>a.localeCompare(b)), orders};
}
export function revenueChartHtml(report, range) {
    // Show every date in the selected range, including days with no revenue.
    // At most 31 daily buckets are requested by the repository.
    const from = range?.from || report.days[0]?.[0];
    const to = range?.to || report.days.at(-1)?.[0];
    const values = new Map(report.days);
    const days = [];
    if (from && to) {
        const end = new Date(to + 'T00:00:00Z');
        for (let date = new Date(from + 'T00:00:00Z'); date <= end && days.length < 31; date.setUTCDate(date.getUTCDate()+1)) {
            const key = date.toISOString().slice(0,10);
            days.push([key,values.get(key)||0]);
        }
    }
    const highest = Math.max(1,...days.map(([,cents])=>cents/100));
    const rawStep = highest/4, magnitude = 10 ** Math.floor(Math.log10(rawStep));
    const step = Math.ceil(rawStep/magnitude)*magnitude, ceiling = step*4;
    const axis = value => new Intl.NumberFormat('en-MY',{notation: value>=10000?'compact':'standard',maximumFractionDigits:value<1?2:1}).format(value);
    const left=42, top=12, width=284, height=150, stride=width/Math.max(1,days.length);
    const ticks = Array.from({length:5},(_,i)=>{
        const y=top+height-i*height/4;
        return `<line x1="${left}" y1="${y}" x2="${left+width}" y2="${y}" class="chart-grid"/><text x="${left-7}" y="${y+3}" text-anchor="end">${e(axis(step*i))}</text>`;
    }).join('');
    const labelEvery = Math.max(1,Math.ceil(days.length/5));
    const bars = days.map(([date,cents],i)=>{
        const barHeight=(cents/100)/ceiling*height, barWidth=Math.min(30,stride*.72), x=left+i*stride+(stride-barWidth)/2;
        const label=new Date(date+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
        return `${cents>0?`<rect x="${x}" y="${top+height-barHeight}" width="${barWidth}" height="${barHeight}" rx="2" class="chart-bar"><title>${e(label)}: ${e(money(cents/100))}</title></rect>`:''}${i%labelEvery===0?`<text x="${left+(i+.5)*stride}" y="${top+height+20}" text-anchor="middle">${e(label)}</text>`:''}`;
    }).join('');
    return `<svg class="revenue-chart-svg" viewBox="0 0 340 195" role="img" aria-label="Daily revenue in Malaysian ringgit from ${e(from)} to ${e(to)}. Expand daily totals below for exact values.">${ticks}${bars}</svg>`;
}
export function reportResultHtml(report, range) {
    return `<div class="revenue-summary"><div class="revenue-total"><p>Total Revenue</p><strong>${e(money(report.total/100))}</strong></div><div><p>Completed repairs</p><strong>${report.orders.length}</strong></div><div><p>Average per repair</p><strong>${e(money(report.orders.length?report.total/100/report.orders.length:0))}</strong></div></div><section class="revenue-chart"><header class="revenue-chart-heading"><h2>Revenue Trend</h2><span class="revenue-chart-unit">RM</span></header>${report.days.length?`${revenueChartHtml(report,range)}<details class="daily-totals"><summary>View daily totals</summary><table class="daily-revenue"><thead><tr><th>Date received</th><th>Revenue</th></tr></thead><tbody>${report.days.map(([date,value])=>`<tr><td>${e(date)}</td><td>${e(money(value/100))}</td></tr>`).join('')}</tbody></table></details>`:'<p class="revenue-empty">No completed repairs in this period.</p>'}</section><section class="revenue-breakdown"><h2>Revenue Breakdown</h2>${report.orders.length?report.orders.map(row=>`<div class="revenue-line"><span><strong>${e(row.customer_name)}</strong><small>${e(row.order_number)} &middot; ${e(row.date_received)}</small></span><strong>${e(money(row.cents/100))}</strong></div>`).join(''):'<p class="revenue-empty">No completed repairs.</p>'}</section>`;
}
