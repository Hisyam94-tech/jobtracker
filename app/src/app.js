import {signaturePad} from './signatures.js?v=4';
import {orderTotal, discountOf} from './charges.js';
import {readLogo, readStamp, reportPhoto} from './report-images.js?v=2';
import {mountUserAdmin} from './user-admin.js?v=5';
import {customersHtml, mountCustomers, customerDialog} from './customers.js?v=5';
import {attachRepairSuggestions, fillCustomer, showNewCustomer} from './repair-controls.js?v=2';
import {RepairImages, mountRepairImages} from './repair-images.js?v=3';
import {Auth} from './auth.js?v=4';
import {mountPasskeys, passkeyMessage, passkeyDevice, offerPasskey, markPasskeyOffered} from './passkeys.js?v=3';
import {Repository} from './data.js?v=13';
import {avatarUrl, mountPicture, pictureField, removeAvatar} from './avatar.js';
import {escapeHtml as e, money, icon, iconButton, field, modal, submitForm, showError, statusLabel} from './ui.js';
import {TEMPLATES, openInvoice} from './invoice.js?v=11';
import {logo, navigation, homeHtml, listHtml, rowsHtml, reportHtml, summarizeRevenue, reportResultHtml, initials, TREND_MODES, trendBuckets, trendPoints, trendHtml} from './workspace-view.js?v=14';

const root = document.querySelector('#app');
const state = {context: null, membership: null, view: 'home', rows: [], search: '', status: '', cursors: [null], page: 0, hasNext: false, generation: 0, controller: null};
let auth, repository, uploadPicture, disposeCustomers, disposeUserAdmin, disposePasskeys, companyPad;
const errorBox = '<p class="error" data-error role="alert" hidden></p>';
const workspaceLoader = '<div class="workspace-loader" role="status" aria-label="Loading"><svg class="orbit" width="110" height="110" viewBox="-20 -20 140 140" aria-hidden="true" focusable="false"><g transform="translate(10 10) scale(.8)"><path fill="#0B57D0" d="M18 10H68L92 34V82Q92 90 84 90H18Q10 90 10 82V18Q10 10 18 10Z"/><circle fill="#fff" cx="30" cy="31" r="8"/><path fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" d="M30 59 44 73 73 44"/></g><circle class="orbit-track" cx="50" cy="50" r="65"/><circle class="orbit-arc" cx="50" cy="50" r="65"/></svg></div>';
const brand = `${logo}<span>JobTracker</span>`;
// Kept here, not in ui.js, so a phone with a cached ui.js still shows it.
const faceIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M8 9v1.5M16 9v1.5M12 9v4h-1M8.5 16c2 1.5 5 1.5 7 0"/></svg>';
const isServiceReport = () => company()?.invoice_template === 'service_report_v1';
const templateOptions = selected => Object.entries(TEMPLATES).map(([key, label]) => `<option value="${key}" ${selected === key ? 'selected' : ''}>${label}</option>`).join('');
const canAdmin = () => ['owner', 'admin'].includes(state.membership?.role);
const company = () => state.membership.company;
function cancelWork() {
    disposeCustomers?.(); disposeCustomers = null;
    disposeUserAdmin?.(); disposeUserAdmin = null;
    disposePasskeys?.(); disposePasskeys = null;
    state.generation++;
    state.controller?.abort();
    document.querySelectorAll('dialog').forEach(dialog => dialog.close());
}
function resetData() {
    cancelWork();
    Object.assign(state, {context: null, membership: null, rows: [], search: '', status: '', cursors: [null], page: 0, hasNext: false, view: 'home'});
}
function authLayout(content) {
    root.innerHTML = `<div class="auth-layout"><section class="auth-content"><div class="auth-card"><a class="auth-brand" href="./">${logo}<span>JobTracker</span></a>${content}</div></section></div>`;
}
function login(message = '') {
    authLayout(`<h1>Sign in</h1><form data-form="login">${errorBox}<fieldset><label class="field"><span>Username</span><input name="username" type="text" required maxlength="32" autocomplete="username" autocapitalize="none" spellcheck="false"></label><label class="field"><span>Password</span><span class="password-input"><input name="password" type="password" required autocomplete="current-password"><button type="button" data-action="password-visibility" aria-label="Show password" title="Show password">${icon('eye')}</button></span></label><div class="form-link-row"><button class="text-button" type="button" data-action="forgot">Forgot password?</button></div><button class="primary full" type="submit">Sign in ${icon('arrow')}</button>${passkeyDevice() ? '<button class="secondary passkey-login" type="button" data-action="passkey-login" aria-label="Sign in with Face ID or passkey" title="Sign in with Face ID or passkey">' + faceIcon + '</button>' : ''}</fieldset></form><p class="access-note">Need an account? Ask your administrator.</p>`);
    showError(root, message);
}
function forgot() {
    authLayout(`<h1>Reset your password</h1><p class="muted intro">Enter your email address to request a reset link.</p><form data-form="forgot">${errorBox}<fieldset>${field('Email address', 'email', '', {type: 'email', required: true, autocomplete: 'email', max: 254})}<button class="primary full" type="submit">Send reset link</button></fieldset><p class="notice" data-notice role="status" hidden></p></form><button class="text-button back-link" data-action="login">Back to sign in</button>`);
}
function passwordSetup() {
    authLayout(`<h1>Set your password</h1><form data-form="set-password">${errorBox}<fieldset>${field('New password', 'password', '', {type: 'password', required: true, autocomplete: 'new-password'})}${field('Confirm password', 'confirmation', '', {type: 'password', required: true, autocomplete: 'new-password'})}<button class="primary full" type="submit">Save password</button></fieldset></form><button class="text-button back-link" data-action="logout">Sign out</button>`);
}
// The details screen keeps returning until every field is filled in. Staff
// cannot edit the company, so they are only asked for their own details.
const needsSetup = () => {
    const profile = state.context?.profile;
    if (!profile?.setup_completed_at || !profile.display_name || !profile.phone) return true;
    return canAdmin() && !(company().phone && company().email && company().address);
};
function requireFilled(values, names) {
    if (names.some(name => !values[name]?.trim())) throw new Error('Fill in every field.');
}
function contactFields(current = {}) {
    return `${field('Business phone', 'business_phone', current.phone, {required: true, type: 'tel', max: 40, autocomplete: 'off'})}${field('Business email', 'business_email', current.email, {required: true, type: 'email', max: 254, autocomplete: 'off'})}<label class="field"><span>Business address</span><textarea name="business_address" rows="3" maxlength="1000" required>${e(current.address)}</textarea></label>`;
}
const contactValues = values => ({phone: values.business_phone.trim(), email: values.business_email.trim(), address: values.business_address.trim()});
function profileFields() {
    const profile = state.context.profile;
    return `${pictureField()}${field('Your name', 'name', profile?.display_name || '', {required: true, max: 100, autocomplete: 'name'})}${field('Your phone', 'phone', profile?.phone || '', {required: true, type: 'tel', max: 40, autocomplete: 'tel'})}`;
}
// Shown to members whose details are incomplete.
function welcome() {
    authLayout(`<h1>Check your details</h1><form data-form="welcome">${errorBox}<fieldset>${profileFields()}${canAdmin() ? `<h2 class="setup-heading">Business details</h2><p class="muted small">These appear on your invoices.</p>${field('Company name', 'company', '', {required: true, max: 150, autocomplete: 'organization'})}${contactFields(company())}` : ''}<button class="primary full" type="submit">Save and continue</button></fieldset></form><button class="text-button back-link" data-action="logout">Sign out</button>`);
    mountSetupPicture();
}
async function savePicture() {
    const path = await uploadPicture();
    if (!path) return;
    const previous = state.context.profile?.avatar_path;
    state.context.profile = await repository.updateAvatar(auth.session.user.id, path);
    await removeAvatar(auth, previous);
}
function mountSetupPicture() { uploadPicture = mountPicture(root, auth, state.context.profile?.avatar_path); }
function setup() {
    authLayout(`<h1>Set up your company</h1><p class="muted intro">You will be the owner of this company.</p><form data-form="setup">${errorBox}<fieldset>${profileFields()}${field('Company name', 'company', '', {required: true, max: 150, autocomplete: 'organization'})}<label class="field"><span>Invoice style</span><select name="template" required>${templateOptions('service_report_v1')}</select></label>${contactFields()}<button class="primary full" type="submit">Create company ${icon('arrow')}</button></fieldset></form><p class="access-note">Joining an existing team? Ask its administrator to assign your account before continuing.</p><button class="text-button" data-action="logout">Sign out</button>`);
    mountSetupPicture();
}
function blocked() {
    authLayout(`<h1>Your workspace is unavailable</h1><p class="muted intro">Your company or membership may be suspended. Ask your administrator to check your access.</p>${errorBox}<button class="primary full" data-action="retry-context">Check access again</button><button class="text-button back-link" data-action="logout">Sign out</button>`);
}
function chooseCompany(memberships) {
    authLayout(`<h1>Choose a company</h1>${errorBox}<div class="company-choices">${memberships.map(membership => `<button class="company-choice" data-action="select-company" data-company="${e(membership.company_id)}"><span><strong>${e(membership.company.name)}</strong><small>${e(membership.role)}</small></span>${icon('arrow')}</button>`).join('')}</div><button class="text-button back-link" data-action="logout">Sign out</button>`);
}
// Redrawing a loader that is already up would send its ring back to the start.
function showLoader() {
    if (!root.querySelector(':scope > .workspace-loader')) root.innerHTML = workspaceLoader;
}
// Lets the ring finish its first turn before the next screen replaces it.
async function finishTurn() {
    const spin = root.querySelector('.orbit-arc')?.getAnimations()[0];
    const left = spin ? spin.effect.getTiming().duration - spin.currentTime : 0;
    if (left > 0) await new Promise(resolve => setTimeout(resolve, left));
}
async function loadContext(desiredCompany) {
    cancelWork();
    state.rows = [];
    state.context = null;
    state.membership = null;
    const generation = state.generation;
    state.controller = new AbortController();
    showLoader();
    try {
        const context = await repository.context(state.controller.signal);
        await finishTurn();
        if (generation !== state.generation) return;
        state.context = context;
        if (!context.memberships.length) return setup();
        const active = context.memberships.filter(m => m.status === 'active' && m.company?.status === 'active');
        if (!active.length) return blocked();
        const selected = active.find(m => m.company_id === desiredCompany) || (active.length === 1 ? active[0] : null);
        if (!selected) return chooseCompany(active);
        selectCompany(selected.company_id);
    } catch (error) {
        if (generation !== state.generation) return;
        authLayout(`<h1>Unable to open your workspace</h1>${errorBox}<button class="primary full" data-action="retry-context">Try again</button><button class="text-button back-link" data-action="logout">Sign out</button>`);
        showError(root, error.message);
    }
}
function selectCompany(id) {
    const membership = state.context.memberships.find(m => m.company_id === id && m.status === 'active' && m.company?.status === 'active');
    if (!membership) throw new Error('Company access is unavailable.');
    cancelWork();
    Object.assign(state, {membership, view: 'home', settingsTab: 'company', search: '', status: '', page: 0, cursors: [null], rows: []});
    if (needsSetup()) return welcome();
    renderWorkspace();
    loadView();
}
function monthRange() {
    const today = localDate();
    return {from: today.slice(0, 8) + '01', to: today};
}
// The Revenue page always totals this calendar year, 1 January to 31 December.
function yearRange() {
    const year = localDate().slice(0, 4);
    return {from: year + '-01-01', to: year + '-12-31'};
}
function renderWorkspace() {
    disposeCustomers?.(); disposeCustomers = null;
    disposeUserAdmin?.(); disposeUserAdmin = null;
    disposePasskeys?.(); disposePasskeys = null;
    const memberships = state.context.memberships.filter(m => m.status === 'active' && m.company?.status === 'active');
    const report = yearRange();
    const content = state.view === 'settings' ? settingsHtml() : state.view === 'customers' ? `<section class="settings-panel customers-panel">${customersHtml()}</section>` : state.view === 'home' ? homeHtml(state.context.profile,state.membership.role,company().name) : state.view === 'revenue' ? reportHtml(report.from,report.to) : listHtml(state);
    root.innerHTML = `<div class="workspace">${navigation(state.view,state.status)}<section class="main-panel main-content"><header class="topbar"><button class="header-home" data-action="navigate" data-view="home" aria-label="Go to Home">${logo}</button><strong>JOBTRACKER</strong><div class="header-actions"><button type="button" class="header-profile" data-action="account-menu" aria-label="Account menu" aria-haspopup="dialog"><span aria-hidden="true">${e(initials(state.context.profile?.display_name) || '?')}</span></button></div></header><div class="company-strip"><label class="sr-only" for="company-select">Company</label><select id="company-select">${memberships.map(m=>`<option value="${e(m.company_id)}" ${m.company_id===company().id?'selected':''}>${e(m.company.name)}</option>`).join('')}</select>${iconButton('logout','logout','Sign out')}</div><div class="page-content">${errorBox}<div id="workspace-content" class="view-${state.view}">${content}</div></div></section></div>`;
    if (state.view === 'customers') disposeCustomers = mountCustomers(root.querySelector('.customer-settings'), repository, company().id, {contacts: isServiceReport()});
    if (state.view === 'settings') {
        const usersTab = root.querySelector('[data-tab=users]');
        disposeUserAdmin = mountUserAdmin(root.querySelector('[data-user-management]'), repository, () => { usersTab.hidden = false; });
        disposePasskeys = mountPasskeys(root.querySelector('[data-passkeys]'), auth);
    }
    if (state.view === 'home') showHomePicture();
    showHeaderPicture();
    const canvas = root.querySelector('[data-company-pad]');
    companyPad = canvas ? signaturePad(canvas) : null;
    const style = root.querySelector('[data-form=company] [name=template]');
    if (style) style.onchange = () => { root.querySelector('[data-report-settings]').hidden = style.value !== 'service_report_v1'; };
    root.querySelector('#company-select').onchange = event => selectCompany(event.target.value);
}
async function showHomePicture() {
    // Loading the overview bumps state.generation, so track the frame itself.
    const frame = root.querySelector('.home-photo');
    const url = await avatarUrl(auth, state.context.profile?.avatar_path).catch(() => '');
    if (!url || !frame?.isConnected) return;
    const image = new Image(); image.src = url; image.alt = ''; image.className = 'home-avatar';
    frame.replaceChildren(image);
}
async function showHeaderPicture() {
    const frame = root.querySelector('.header-profile');
    const url = await avatarUrl(auth, state.context.profile?.avatar_path).catch(() => '');
    if (!url || !frame?.isConnected) return;
    const image = new Image(); image.src = url; image.alt = '';
    frame.replaceChildren(image);
}
function accountMenu() {
    const cog = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>';
    const choice = (value, name, label, hint = '') => `<button class="sheet-item${value === 'logout' ? ' sheet-delete' : ''}" type="button" data-account="${value}" aria-label="${label}"><span class="sheet-icon">${name === 'settings' ? cog : icon(name)}</span><span class="sheet-text"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span>${hint ? '<span class="sheet-chevron" aria-hidden="true">&rsaquo;</span>' : ''}</button>`;
    const avatar = root.querySelector('.header-profile').innerHTML;
    const dialog = modal('Account', `<div class="sheet-who"><span class="header-profile" aria-hidden="true">${avatar}</span><div><strong>${e(state.context.profile?.display_name || 'Your profile')}</strong><small>${e(auth.session.user.email)}</small></div></div><div class="sheet-group">${choice('customers', 'user', 'Customers', 'Names and contacts')}${choice('settings', 'settings', 'Settings', 'Company and account')}</div><div class="sheet-group">${choice('logout', 'logout', 'Sign out')}</div>`);
    dialog.classList.add('order-sheet', 'account-sheet');
    dialog.addEventListener('click', event => {
        // A click on the dialog element itself is a tap on the backdrop.
        if (event.target === dialog) { dialog.close(); return; }
        const choice = event.target.closest('[data-account]')?.dataset.account;
        if (!choice) return;
        dialog.close();
        if (choice === 'customers') showCustomers();
        else if (choice === 'logout') auth.signOut().catch(error => showError(root, error.message));
        else openView('settings');
    });
}
function openView(view, status = '') {
    cancelWork(); state.view = view; state.search = ''; state.status = status; state.page = 0; state.cursors = [null]; state.rows = [];
    renderWorkspace(); loadView();
}
// Opens the new record form from anywhere, on top of its own list.
async function startNew(view) {
    if (state.view !== view) {
        cancelWork(); state.view = view; state.search = ''; state.status = ''; state.page = 0; state.cursors = [null];
        renderWorkspace();
        const loading = loadList(), generation = state.generation;
        await loading;
        if (generation !== state.generation) return;
    }
    if (state.membership && state.view === view) editor();
}
function showCustomers() {
    cancelWork(); state.view = 'customers'; state.rows = [];
    renderWorkspace();
}
function newCustomer() {
    showCustomers();
    // The page's own button opens the form; phones hide it from view.
    root.querySelector('[data-customer-action=add]').click();
}
// The phone's bottom "Add" button.
async function showInvoice(record, current) {
    await openInvoiceFor(record, current);
    const subtitle = document.querySelector('.invoice-preview .invoice-heading small');
    if (subtitle) subtitle.textContent = [record.customer_name, record.order_number].filter(Boolean).join(' \u00b7 ');
}
async function openInvoiceFor(record, current) {
    if (current.invoice_template !== 'service_report_v1') return openInvoice(record, current);
    const generation = state.generation;
    // The shop's owner is who to contact about the report.
    const contact = {name: state.context.profile?.display_name, phone: state.context.profile?.phone};
    const service = new RepairImages(auth, record.company_id);
    const photos = await Promise.all((record.images || []).map(async reference => {
        try { return {caption: reference.caption || '', src: await reportPhoto(await service.preview(reference))}; }
        catch { return {caption: reference.caption || 'Photo unavailable', src: ''}; }
    }));
    if (generation === state.generation) openInvoice(record, current, {contact, photos});
}
async function openRecord(action, recordId) {
    const generation = state.generation, id = company().id, kind = state.view;
    const record = await repository.detail(kind, id, recordId);
    if (generation !== state.generation) return;
    if (action === 'detail') orderDetail(record);
    if (action === 'edit') editor(record);
    if (action === 'notes') notesDialog(record);
    if (action === 'delete') deleteDialog(record);
    if (action === 'invoice') {
        const current = await repository.company(id);
        if (generation === state.generation) await showInvoice(record, current);
    }
}
function orderMenu(recordId) {
    const row = state.rows.find(item => item.id === recordId);
    if (!row) return;
    // The accessible name stays the action alone; the hint underneath describes it.
    const choice = (action, name, label, hint = '') => `<button class="sheet-item${action === 'delete' ? ' sheet-delete' : ''}" type="button" data-choice="${action}" aria-label="${label}"><span class="sheet-icon">${icon(name)}</span><span class="sheet-text"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span>${hint ? '<span class="sheet-chevron" aria-hidden="true">&rsaquo;</span>' : ''}</button>`;
    const received = row.date_received ? new Date(row.date_received + 'T12:00:00').toLocaleDateString('en-MY', {day:'numeric', month:'short'}) : '';
    const dialog = modal(`Order ${row.order_number}`, `<div class="sheet-summary"><div><strong>${e(row.customer_name)}</strong><small>${e([row.device, row.issue].filter(Boolean).join(' \u00b7 '))}</small><small>${e([row.order_number, received].filter(Boolean).join(' \u00b7 '))}</small></div><div class="sheet-total"><strong>${e(money(orderTotal(row)))}</strong><span class="status status-${e(row.status)}">${e(statusLabel(row.status))}</span></div></div><div class="sheet-group">${choice('detail', 'eye', 'View order', 'Details, photos and charges')}${choice('invoice', 'orders', 'View invoice', 'Preview and print')}${choice('notes', 'note', 'Order notes', 'Updates on this job')}${choice('edit', 'edit', 'Edit order', 'Change details, status or charges')}</div>${canAdmin() ? `<div class="sheet-group">${choice('delete', 'trash', 'Delete order')}</div>` : ''}`);
    dialog.classList.add('order-sheet');
    dialog.addEventListener('click', event => {
        // A click on the dialog element itself is a tap on the backdrop.
        if (event.target === dialog) { dialog.close(); return; }
        const action = event.target.closest('[data-choice]')?.dataset.choice;
        if (!action) return;
        dialog.close();
        openRecord(action, recordId).catch(error => showError(root, error.message));
    });
}
function addMenu() {
    // The accessible name stays the action alone; the hint underneath describes it.
    const choice = (value, name, label, hint) => `<button class="sheet-item" type="button" data-add="${value}" aria-label="${label}"><span class="sheet-icon">${icon(name)}</span><span class="sheet-text"><b>${label}</b><small>${hint}</small></span><span class="sheet-chevron" aria-hidden="true">&rsaquo;</span></button>`;
    const dialog = modal('Add', `<div class="sheet-group">${choice('order', 'orders', 'New order', 'Book in a device for repair')}${choice('part', 'parts', 'Add part', 'Put a spare part into stock')}${choice('customer', 'user', 'Add customer', 'Save their name and contact')}</div>`);
    dialog.classList.add('order-sheet', 'add-sheet');
    dialog.addEventListener('click', event => {
        // A click on the dialog element itself is a tap on the backdrop.
        if (event.target === dialog) { dialog.close(); return; }
        const choice = event.target.closest('[data-add]')?.dataset.add;
        if (!choice) return;
        dialog.close();
        if (choice === 'customer') newCustomer();
        else startNew(choice === 'part' ? 'parts' : 'orders').catch(error => showError(root, error.message));
    });
}
function loadView() {
    if (state.view === 'home') return loadOverview();
    if (state.view === 'revenue') return loadReport();
    if (state.view === 'orders' || state.view === 'parts') return loadList();
}
async function loadOverview() {
    state.controller?.abort(); state.controller = new AbortController();
    const signal = state.controller.signal, generation = ++state.generation, id = company().id;
    showError(root,'');
    const range = monthRange();
    await Promise.all([
        repository.overview(id,signal).then(values => {
            if (generation !== state.generation) return;
            for (const [key,value] of Object.entries(values)) root.querySelector(`[data-metric="${key}"]`).textContent = value.toLocaleString();
        }).catch(error => { if (generation === state.generation) showError(root,error.message); }),
        repository.revenue(id,range.from,range.to,signal).then(rows => {
            if (generation !== state.generation) return;
            root.querySelector('[data-metric="revenue"]').textContent = money(summarizeRevenue(rows).total/100);
        }).catch(error => {
            if (generation !== state.generation) return;
            root.querySelector('[data-metric="revenue"]').textContent = 'Unavailable';
            showError(root,error.message);
        })
    ]);
}
// The trend looks back from today.
async function loadTrend() {
    const body = root.querySelector('#trend-body');
    if (!body) return;
    const mode = state.trendMode || 'daily', generation = state.generation, request = state.trendRequest = (state.trendRequest || 0) + 1;
    const stale = () => generation !== state.generation || request !== state.trendRequest;
    const buckets = trendBuckets(mode, localDate());
    root.querySelector('#trend-span').textContent = `${TREND_MODES[mode][0]} \u00b7 ${TREND_MODES[mode][1].toLowerCase()}`;
    body.innerHTML = '<p class="revenue-empty" role="status">Loading trend...</p>';
    // One request reads at most 31 days, so neighbouring bars are grouped up to that.
    const chunks = [];
    for (const bucket of buckets) {
        const chunk = chunks.at(-1);
        if (chunk && Date.parse(bucket.to) - Date.parse(chunk.from) <= 30 * 86400000) chunk.to = bucket.to;
        else chunks.push({from: bucket.from, to: bucket.to});
    }
    try {
        const signal = state.controller.signal, id = company().id;
        const rows = (await Promise.all(chunks.map(chunk => repository.revenue(id, chunk.from, chunk.to, signal)))).flat();
        if (!stale()) body.innerHTML = trendHtml(trendPoints(buckets, summarizeRevenue(rows).days), mode);
    } catch (error) {
        if (!stale()) body.innerHTML = `<p class="revenue-empty">${e(error.message)}</p>`;
    }
}
function trendMenu() {
    const current = state.trendMode || 'daily';
    const choice = ([value, [name, span]]) => `<button class="sheet-item" type="button" data-trend="${value}" aria-label="${name}" aria-pressed="${value === current}"><span class="sheet-text"><b>${name}</b><small>${span}</small></span><span class="sheet-chevron" aria-hidden="true">${value === current ? '&#10003;' : ''}</span></button>`;
    const dialog = modal('Revenue trend', `<div class="sheet-group">${Object.entries(TREND_MODES).map(choice).join('')}</div>`);
    dialog.classList.add('order-sheet', 'add-sheet');
    dialog.addEventListener('click', event => {
        if (event.target === dialog) { dialog.close(); return; }
        const mode = event.target.closest('[data-trend]')?.dataset.trend;
        if (!mode) return;
        dialog.close();
        state.trendMode = mode;
        loadTrend();
    });
}
async function loadReport() {
    state.controller?.abort(); state.controller = new AbortController();
    const generation = ++state.generation, range = yearRange();
    const target = root.querySelector('#report-result');
    target.innerHTML = '<p class="empty" role="status">Loading revenue...</p>'; showError(root,'');
    try {
        const id = company().id, signal = state.controller.signal;
        const [rows, unpaid] = await Promise.all(['completed', 'Pending-Payment'].map(status => repository.yearRevenue(id,range.from,range.to,signal,status)));
        if (generation !== state.generation) return;
        target.innerHTML = reportResultHtml(summarizeRevenue(rows),range,summarizeRevenue(unpaid));
        await loadTrend();
    } catch (error) {
        if (generation !== state.generation) return;
        target.innerHTML = ''; showError(root,error.message);
    }
}

function editProfile() {
    const generation = state.generation;
    const profile = state.context.profile;
    const dialog = modal('Edit profile',`<form>${errorBox}<fieldset>${pictureField()}${field('Your name','display_name',profile?.display_name,{required:true,max:100,autocomplete:'name'})}${field('Phone','phone',profile?.phone,{required:true,type:'tel',max:40,autocomplete:'tel'})}<button class="primary" type="submit">Save profile</button></fieldset></form>`);
    const form = dialog.querySelector('form');
    uploadPicture = mountPicture(form, auth, profile?.avatar_path);
    form.onsubmit = event => { event.preventDefault(); submitForm(form, async () => {
        const name = form.elements.display_name.value.trim();
        if (!name) throw new Error('Enter your name.');
        const updated = await repository.updateProfile(auth.session.user.id,name,profile.updated_at,form.elements.phone.value.trim()||null);
        if (generation !== state.generation) return;
        state.context.profile = updated;
        await savePicture();
        if (generation !== state.generation) return;
        dialog.close(); renderWorkspace(); loadView();
    }); };
}
// Turns a dialog into a bottom sheet (a centred card on wider screens) with a subtitle.
function asSheet(dialog, record, extra = '') {
    dialog.classList.add('action-sheet');
    if (extra) dialog.classList.add(extra);
    const subtitle = [record.customer_name, record.order_number].filter(Boolean).join(' \u00b7 ');
    const title = dialog.querySelector('header h2');
    title.insertAdjacentHTML('beforebegin', '<div class="sheet-title"></div>');
    title.previousElementSibling.append(title);
    title.insertAdjacentHTML('afterend', `<small>${e(subtitle)}</small>`);
}
const shortDay = value => value ? new Date(value + 'T12:00:00').toLocaleDateString('en-MY', {day:'numeric', month:'short'}) : '';
function noteTime(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString('en-MY', {day:'numeric', month:'short', hour:'numeric', minute:'2-digit'});
}
function orderDetail(record) {
    if (!Array.isArray(record.components_changed)) throw new Error('This order has invalid component data.');
    const generation = state.generation;
    const charges = record.components_changed.map(c => `<div class="charge-line"><span>${e(c.name)}</span><strong>${e(money(c.cost))}</strong></div>`).join('') || '<p>No charges added.</p>';
    const discount = discountOf(record) ? `<div class="charge-line"><span>Discount</span><strong>-${e(money(discountOf(record)))}</strong></div>` : '';
    const total = money(orderTotal(record));
    const contact = [record.phone, record.email].filter(Boolean).join(' \u00b7 ');
    const dates = [record.date_received ? `Received ${shortDay(record.date_received)}` : '', record.status === 'completed' && record.end_date ? `Completed ${shortDay(record.end_date)}` : ''].filter(Boolean).join(' \u00b7 ');
    const dialog = modal('Order details', `<div class="order-detail"><div class="order-hero"><div><small>Total</small><strong>${e(total)}</strong></div><span class="status status-${e(record.status)}">${e(statusLabel(record.status))}</span></div><section><h3>Customer</h3><strong>${e(record.customer_name)}</strong>${contact ? `<p>${e(contact)}</p>` : ''}${record.customer_address ? `<p>${e(record.customer_address)}</p>` : ''}</section><section><h3>Device</h3><strong>${e(record.device)}</strong><p>${e(record.issue)}</p><p>${e(dates)}</p></section><section><h3>Charges</h3>${charges}${discount}<div class="charge-line charge-total"><span>Total</span><strong>${e(total)}</strong></div></section><section data-repair-images></section>${canAdmin() ? '<button class="sheet-link-danger" type="button" data-detail="delete">Delete order</button>' : ''}${errorBox}<div class="detail-actions sheet-footer"><button class="sheet-square" type="button" data-detail="edit" aria-label="Edit order" title="Edit order">${icon('edit')}</button><button class="sheet-square" type="button" data-detail="notes" aria-label="Order notes" title="Order notes">${icon('note')}</button><button class="primary" type="button" data-detail="invoice">View invoice</button></div></div>`);
    asSheet(dialog, record);
    mountRepairImages(dialog.querySelector('[data-repair-images]'), dialog, new RepairImages(auth, record.company_id), record.images, false);
    dialog.addEventListener('click', async event => {
        const button = event.target.closest('[data-detail]');
        if (!button || generation !== state.generation) return;
        button.disabled = true;
        try {
            if (button.dataset.detail === 'invoice') {
                const current = await repository.company(company().id);
                if (generation !== state.generation) return;
                dialog.close(); await showInvoice(record,current);
            } else {
                dialog.close();
                if (button.dataset.detail === 'edit') editor(record);
                if (button.dataset.detail === 'notes') notesDialog(record);
                if (button.dataset.detail === 'delete') deleteDialog(record);
            }
        } catch (error) { showError(dialog,error.message); }
        finally { if (button.isConnected) button.disabled = false; }
    });
}
// Extra details printed on the service report.
function reportSettings(current) {
    const details = current.report_details || {};
    const saved = (key, label) => details[key] ? `<div class="signed"><img src="${e(details[key])}" alt="${label}"><label class="checkbox"><input type="checkbox" name="remove_${key}" value="1"> Remove</label></div>` : '';
    return `<div class="report-settings" data-report-settings ${current.invoice_template === 'service_report_v1' ? '' : 'hidden'}><h3>Service report details</h3><label class="field"><span>Logo</span><input type="file" name="logo_file" accept="image/png,image/jpeg,image/webp"></label>${details.logo ? `<img class="report-logo" src="${e(details.logo)}" alt="Current logo"><label class="checkbox"><input type="checkbox" name="remove_logo" value="1"> Remove logo</label>` : ''}${field('Registration number', 'registration_number', details.registration_number, {max: 60})}${field('Line under the company name', 'subtitle', details.subtitle, {max: 150})}<label class="field"><span>Remarks</span><textarea name="remarks" rows="3" maxlength="1000">${e(details.remarks)}</textarea></label>${field('Bank name', 'bank_name', details.bank_name, {max: 80})}${field('Account name', 'bank_account_name', details.bank_account_name, {max: 120})}${field('Account number', 'bank_account_number', details.bank_account_number, {max: 40})}<div class="signature-field"><h3>Our signature</h3><p class="muted small">Printed on every report.</p>${saved('signature', 'Saved signature')}<canvas width="600" height="220" data-company-pad aria-label="Our signature drawing area"></canvas><button type="button" class="text-button" data-action="clear-company-pad">Clear</button></div><div class="signature-field"><h3>Company stamp</h3>${saved('stamp', 'Saved stamp')}<label class="field"><span>Photo of the stamp</span><input type="file" name="stamp_file" accept="image/png,image/jpeg,image/webp"></label></div></div>`;
}
async function reportDetails(form, current) {
    const before = current.report_details || {};
    const text = name => form.elements[name].value.trim();
    const file = form.elements.logo_file.files[0], stamp = form.elements.stamp_file.files[0];
    return {registration_number: text('registration_number'), subtitle: text('subtitle'), remarks: text('remarks'),
        bank_name: text('bank_name'), bank_account_name: text('bank_account_name'), bank_account_number: text('bank_account_number'),
        logo: file ? await readLogo(file) : form.elements.remove_logo?.checked ? '' : before.logo || '',
        // A new drawing or photo wins over "Remove".
        signature: companyPad?.drawn ? companyPad.data() : form.elements.remove_signature?.checked ? '' : before.signature || '',
        stamp: stamp ? await readStamp(stamp) : form.elements.remove_stamp?.checked ? '' : before.stamp || ''};
}
function settingsHtml() {
    const current = company();
    const active = state.settingsTab || 'company';
    const tab = (id, label, hidden = false) => `<button type="button" role="tab" id="settings-tab-${id}" aria-controls="settings-panel-${id}" aria-selected="${active === id}" data-action="settings-tab" data-tab="${id}" ${hidden ? 'hidden' : ''}>${label}</button>`;
    const panel = (id, content) => `<div role="tabpanel" id="settings-panel-${id}" aria-labelledby="settings-tab-${id}" data-settings-panel="${id}" ${active === id ? '' : 'hidden'}>${content}</div>`;
    return `<section class="settings-panel"><div class="settings-title"><div><h2>Settings</h2></div></div><div class="settings-tabs" role="tablist" aria-label="Settings sections">${tab('company', 'Company details')}${tab('account', 'My account')}${tab('users', 'Add users', true)}</div>${panel('company', `<form data-form="company">${errorBox}<fieldset ${canAdmin() ? '' : 'disabled'}>${field('Company name', 'name', current.name, {required: true, max: 150})}<label class="field"><span>Invoice style</span><select name="template" required><option value="">Choose an invoice style</option>${templateOptions(current.invoice_template)}</select></label>${contactFields(current)}${reportSettings(current)}${canAdmin() ? '<button class="primary" type="submit">Save company details</button>' : ''}</fieldset><p class="notice" data-notice role="status" hidden></p></form>${canAdmin() ? '' : '<p class="access-note">An owner or administrator can edit company details.</p>'}`)}${panel('account', `<h3>Sign-in</h3><p class="muted">${e(auth.session.user.email)}</p><button class="secondary" data-action="change-password">Change password</button><div class="settings-divider"></div><h3>Passkeys</h3><div data-passkeys></div>`)}${panel('users', '<div data-user-management></div>')}</section>`;
}
function showSettingsTab(id) {
    state.settingsTab = id;
    for (const tab of root.querySelectorAll('[data-tab]')) tab.setAttribute('aria-selected', String(tab.dataset.tab === id));
    for (const panel of root.querySelectorAll('[data-settings-panel]')) panel.hidden = panel.dataset.settingsPanel !== id;
}
async function loadList() {
    state.controller?.abort();
    state.controller = new AbortController();
    const generation = ++state.generation;
    const target = root.querySelector('#record-list');
    if (!target || !state.membership) return;
    state.rows = [];
    target.innerHTML = '<div class="empty" role="status">Loading records...</div>';
    root.querySelector('[data-action=previous]').disabled = true;
    root.querySelector('[data-action=next]').disabled = true;
    root.querySelector('#page-summary').textContent = '';
    showError(root, '');
    try {
        const result = await repository.list(state.view, company().id, {search: state.search, status: state.status, cursor: state.cursors[state.page], signal: state.controller.signal});
        if (generation !== state.generation) return;
        state.rows = result.rows;
        state.hasNext = result.hasNext;
        state.lowOnly = false; state.lowParts = [];
        renderRows();
        if (state.view === 'parts') loadLowStock(generation);
    } catch (error) {
        if (generation !== state.generation) return;
        target.innerHTML = '<div class="empty">Records could not be loaded. Refresh to try again.</div>';
        showError(root, error.message);
        root.querySelector('[data-action=previous]').disabled = state.page === 0;
    }
}
async function loadLowStock(generation) {
    // The list still works without the warning, so a failure here is ignored.
    const low = await repository.lowStock(company().id, state.controller.signal).catch(() => []);
    if (generation !== state.generation || state.view !== 'parts') return;
    // One object per part, so a stock change shows in the list and the warning alike.
    state.lowParts = low.map(part => state.rows.find(row => row.id === part.id) || part);
    renderRows();
}
const findPart = id => state.rows.find(row => row.id === id) || state.lowParts.find(row => row.id === id);
// Shows the new number at once, then saves. Taps made while saving are sent after it.
async function stepStock(id, step) {
    const part = findPart(id);
    if (!part) return;
    const next = Math.max(0, part.quantity + step);
    if (next === part.quantity) return;
    if (!part.saving) part.saved = part.quantity;
    part.quantity = next;
    if (next <= part.min_quantity && !state.lowParts.includes(part)) state.lowParts.push(part);
    const refresh = () => {
        if (state.view !== 'parts' || !root.querySelector('#record-list') || findPart(id) !== part) return;
        const focused = document.activeElement?.closest('[data-action=stock]')?.dataset;
        const button = focused && `[data-action=stock][data-id="${focused.id}"][data-step="${focused.step}"]`;
        renderRows();
        if (button) root.querySelector(button)?.focus({preventScroll: true});
    };
    refresh();
    if (part.saving) return;
    part.saving = true;
    const companyId = company().id;
    showError(root, '');
    try {
        while (part.saved !== part.quantity) {
            const sending = part.quantity;
            const row = await repository.save('parts', companyId, {quantity: sending}, part);
            part.updated_at = row.updated_at; part.saved = sending;
        }
    } catch (error) {
        part.quantity = part.saved;
        showError(root, error.message);
    } finally { part.saving = false; refresh(); }
}
function partMenu(recordId) {
    const part = findPart(recordId);
    if (!part) return;
    const choice = (action, name, label) => `<button class="sheet-item${action === 'delete' ? ' sheet-delete' : ''}" type="button" data-choice="${action}" aria-label="${label}"><span class="sheet-icon">${icon(name)}</span><span class="sheet-text"><b>${label}</b></span></button>`;
    const dialog = modal('Part ' + part.part_number, `<div class="sheet-summary"><div><strong>${e(part.part_name)}</strong><small>${e([part.part_number, part.category, part.location].filter(Boolean).join(' \u00b7 '))}</small></div><div class="sheet-total"><strong>${e(money(part.unit_price))}</strong></div></div><div class="sheet-group">${choice('edit', 'edit', 'Edit part')}</div>${canAdmin() ? `<div class="sheet-group">${choice('delete', 'trash', 'Delete part')}</div>` : ''}`);
    dialog.classList.add('order-sheet');
    dialog.addEventListener('click', event => {
        // A click on the dialog element itself is a tap on the backdrop.
        if (event.target === dialog) { dialog.close(); return; }
        const action = event.target.closest('[data-choice]')?.dataset.choice;
        if (!action) return;
        dialog.close();
        openRecord(action, recordId).catch(error => showError(root, error.message));
    });
}
function renderRows() {
    const target = root.querySelector('#record-list');
    target.innerHTML = rowsHtml(state,canAdmin());
    root.querySelector('#page-summary').textContent = `Page ${state.page + 1} · ${state.rows.length} record${state.rows.length === 1 ? '' : 's'}`;
    root.querySelector('[data-action=previous]').disabled = state.page === 0;
    root.querySelector('[data-action=next]').disabled = !state.hasNext;
}
function localDate() { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`; }
function componentRow(component = {name: '', cost: 0}) {
    if (!isServiceReport()) return `<div class="component-row" data-qty="${e(component.qty)}" data-unit="${e(component.unit_price)}" data-cost="${e(component.cost)}">${field('Description', 'component_name', component.name, {required: true, max: 200})}${field('Cost (RM)', 'component_cost', component.cost, {type: 'number', required: true, min: 0, max: 99999999.99, step: '0.01'})}${iconButton('remove-component', 'close', 'Remove charge')}</div>`;
    return `<div class="component-row report-row">${field('Description', 'component_name', component.name, {required: true, max: 200})}${field('Qty', 'component_qty', component.qty ?? 1, {type: 'number', required: true, min: 1, max: 9999, step: '1'})}${field('Unit price (RM)', 'component_unit', component.unit_price ?? component.cost, {type: 'number', required: true, min: 0, max: 99999999.99, step: '0.01'})}${iconButton('remove-component', 'close', 'Remove charge')}</div>`;
}
function readCharge(row) {
    const name = row.querySelector('[name=component_name]').value.trim();
    const unit = row.querySelector('[name=component_unit]');
    if (unit) {
        const qty = Number(row.querySelector('[name=component_qty]').value), price = Number(unit.value);
        return {name, qty, unit_price: price, cost: Math.round(qty * price * 100) / 100};
    }
    const cost = Number(row.querySelector('[name=component_cost]').value);
    // Keep the quantity detail while the line total is unchanged.
    return row.dataset.qty && Number(row.dataset.cost) === cost ? {name, qty: Number(row.dataset.qty), unit_price: Number(row.dataset.unit), cost} : {name, cost};
}
// An order needs a saved customer. Editing an order without changing its name is left alone.
async function requireCustomer(form, companyId, record) {
    const name = form.elements.customer_name.value.trim();
    if (form.elements.customer_id.value || (record && name === record.customer_name.trim())) return;
    if (!name) throw new Error('Enter the customer name.');
    const {rows} = await repository.customers(companyId, {search: name.slice(0, 100), field: 'customer_name'});
    const matches = rows.filter(row => row.customer_name.trim().toLowerCase() === name.toLowerCase());
    if (matches.length === 1) return fillCustomer(form, matches[0]);
    if (matches.length) throw new Error('More than one customer has that name. Pick one from the list.');
    showNewCustomer(form, true);
    // The submit button is at the bottom, so bring the prompt into view.
    form.querySelector('[data-new-customer]').scrollIntoView({block: 'center'});
    throw new Error(`"${name}" isn't a saved customer yet. Add them first.`);
}
function serviceFields(service) {
    return `${field('Serial no. (optional)', 'serial_number', service.serial_number, {max: 60})}<label class="field"><span>Under warranty</span><select name="warranty"><option value="no">No</option><option value="yes" ${service.warranty === 'yes' ? 'selected' : ''}>Yes</option></select></label><label class="field wide"><span>Diagnostic / recommendation</span><textarea name="diagnostic" rows="5" maxlength="4000">${e(service.diagnostic)}</textarea></label>`;
}
function serviceValues(values, record) {
    const profile = state.context.profile || {};
    const before = record?.service || {};
    return {...before,
        serial_number: values.serial_number.trim(), warranty: values.warranty,
        diagnostic: values.diagnostic.trim(), discount: Number(values.discount || 0),
        // Whoever first fills in the report is the technician on it.
        technician_name: before.technician_name || profile.display_name || '', technician_phone: before.technician_phone || profile.phone || ''};
}
// Charges as a compact table: one button adds a row, and the bar underneath keeps the total.
function chargesBlock(item) {
    const report = isServiceReport(), service = item.service || {};
    return `<div class="charges-heading"><h3>Components &amp; charges</h3><span data-charge-count></span></div><div class="charge-table${report ? ' with-qty' : ''}"><div class="charge-head" aria-hidden="true"><span>Item</span>${report ? '<span>Qty</span>' : ''}<span>Price (RM)</span></div><div data-components>${(item.components_changed || []).map(componentRow).join('')}</div><button type="button" class="charge-add" data-action="add-component">+ Add item</button></div><div class="charge-bar"><div><small data-total-note>Total</small><strong data-total></strong></div>${report ? '<button type="button" data-action="edit-discount" aria-expanded="false">Edit discount</button>' : ''}</div>${report ? `<div class="charge-discount" hidden>${field('Discount (RM)', 'discount', service.discount || '', {type: 'number', min: 0, max: 99999999.99, step: '0.01'})}</div>` : ''}`;
}
// Totals from what is typed now, before anything is saved.
function updateCharges(form) {
    const rows = Array.from(form.querySelectorAll('.component-row'), readCharge);
    const components_changed = rows.map(row => ({cost: Number.isFinite(row.cost) ? row.cost : 0}));
    const service = {discount: Number(form.elements.discount?.value) || 0};
    const discount = discountOf({service});
    form.querySelector('[data-charge-count]').textContent = `${rows.length} ${rows.length === 1 ? 'item' : 'items'}`;
    form.querySelector('[data-total]').textContent = money(orderTotal({components_changed, service}));
    form.querySelector('[data-total-note]').textContent = discount ? `Total after ${money(discount)} discount` : 'Total';
}
function statusPicker(status) {
    // The usual path is shown as steps; cancelling sits apart from it.
    const radio = value => `<input type="radio" name="status" value="${value}" ${status === value ? 'checked' : ''}>`;
    const steps = ['in-progress', 'Pending-Payment', 'completed'].map((value, index) => `<label>${radio(value)}<em aria-hidden="true">${index + 1}</em><span>${statusLabel(value)}</span></label>`).join('');
    return `<div class="status-picker" role="radiogroup" aria-label="Status"><div class="status-steps">${steps}</div><label class="status-cancel">${radio('cancelled')}<span class="cancel-offer">Cancel this order</span><span class="cancel-done">Order cancelled. Tap a step to undo.</span></label></div>`;
}
function editOrderContent(item) {
    const status = item.status || 'in-progress';
    const hidden = ['phone', 'email', 'customer_id', 'customer_address'].map(name => `<input type="hidden" name="${name}" value="${e(item[name])}">`).join('');
    return `<section class="edit-card"><h3>Status</h3>${statusPicker(status)}</section><section class="edit-card"><h3>Customer and device</h3><div class="form-grid">${field('Order number', 'order_number', item.order_number, {required: true, max: 20})}${field('Customer name', 'customer_name', item.customer_name, {required: true, max: 100})}<div class="field wide new-customer" data-new-customer hidden><button class="secondary" type="button" data-action="add-new-customer"></button></div>${field('Device', 'device', item.device, {required: true, max: 100})}${hidden}<label class="field wide"><span>Issue description</span><textarea name="issue" required rows="3">${e(item.issue)}</textarea></label>${isServiceReport() ? serviceFields(item.service || {}) : ''}</div></section><section class="edit-card"><h3>Dates</h3><div class="form-grid edit-dates">${field('Date received', 'date_received', item.date_received || localDate(), {type: 'date', required: true})}${field('Date completed', 'end_date', item.end_date, {type: 'date'})}</div></section><section class="repair-images edit-card" data-repair-images></section><section class="edit-card">${chargesBlock(item)}</section>`;
}
function editor(record = null) {
    const kind = state.view;
    const companyId = company().id;
    const generation = state.generation;
    const isOrder = kind === 'orders';
    const item = record || {};
    if (isOrder && record && !Array.isArray(item.components_changed)) throw new Error('This order has invalid component data.');
    const editing = isOrder && Boolean(record);
    let content = isOrder ? `<div class="form-grid">${field('Order number', 'order_number', item.order_number, {required: true, max: 20})}${field('Customer name', 'customer_name', item.customer_name, {required: true, max: 100})}<div class="field wide new-customer" data-new-customer hidden><button class="secondary" type="button" data-action="add-new-customer"></button></div>${field('Device', 'device', item.device, {required: true, max: 100})}<div class="status-field"><span>Status</span>${statusPicker(item.status || 'in-progress')}</div>${field('Date received', 'date_received', item.date_received || localDate(), {type: 'date', required: true})}${field('Date completed', 'end_date', item.end_date, {type: 'date'})}<input type="hidden" name="phone" value="${e(item.phone)}"><input type="hidden" name="email" value="${e(item.email)}"><input type="hidden" name="customer_id" value="${e(item.customer_id)}"><input type="hidden" name="customer_address" value="${e(item.customer_address)}"><label class="field wide"><span>Issue description</span><textarea name="issue" required rows="3">${e(item.issue)}</textarea></label>${isServiceReport() ? serviceFields(item.service || {}) : ''}</div><section class="repair-images" data-repair-images></section>${chargesBlock(item)}` : `<div class="form-grid">${field('Part number', 'part_number', item.part_number, {required: true, max: 50})}${field('Part name', 'part_name', item.part_name, {required: true, max: 100})}${field('Quantity', 'quantity', item.quantity ?? 0, {type: 'number', required: true, min: 0, max: 2147483647, step: '1'})}${field('Unit price (RM)', 'unit_price', item.unit_price ?? 0, {type: 'number', required: true, min: 0, max: 99999999.99, step: '0.01'})}${field('Minimum quantity', 'min_quantity', item.min_quantity ?? 5, {type: 'number', required: true, min: 0, max: 2147483647, step: '1'})}${field('Category', 'category', item.category ?? 'Other', {required: true, max: 50})}${field('Supplier (optional)', 'supplier', item.supplier, {max: 100})}${field('Store location (optional)', 'location', item.location, {max: 50})}<label class="field wide"><span>Description</span><textarea name="description" rows="3">${e(item.description)}</textarea></label></div>`;
    if (editing) content = editOrderContent(item);
    const dialog = modal(editing ? 'Edit order' : `${record ? 'Edit' : 'New'} ${isOrder ? 'repair order' : 'spare part'}`, `<form>${errorBox}<fieldset>${content}<div class="dialog-footer${editing ? ' sheet-footer' : ''}"><button class="secondary" type="button" data-action="cancel">Cancel</button><button class="primary" type="submit">${record ? 'Save changes' : isOrder ? 'Create order' : 'Add part'}</button></div></fieldset></form>`);
    if (editing) asSheet(dialog, record, 'edit-sheet');
    const form = dialog.querySelector('form');
    let images, suggested = '';
    // Fill in the next order number unless the user has already typed one.
    const suggestNumber = async () => {
        const next = await repository.suggestOrderNumber(companyId);
        const input = form.elements.order_number;
        if (next && dialog.open && (!input.value || input.value === suggested)) input.value = suggested = next;
    };
    if (isOrder && !record) suggestNumber().catch(() => {});
    // Every form keeps its title and buttons in place, the same way.
    dialog.classList.add('repair-dialog');
    if (isOrder) {
        attachRepairSuggestions(dialog, repository, companyId);
        images = mountRepairImages(dialog.querySelector('[data-repair-images]'), dialog, new RepairImages(auth, companyId), item.images || [], true);
        const received = form.elements.date_received, completed = form.elements.end_date;
        const updateMinimum = () => { completed.min = received.value; };
        received.addEventListener('change', updateMinimum); updateMinimum();
        // Only a completed order has a completed date, and it must have one. Others show a dash.
        let chosen = completed.value;
        const requireCompleted = () => {
            const done = form.elements.status.value === 'completed';
            if (!done && completed.type === 'date') {
                chosen = completed.value; completed.type = 'text'; completed.value = '-';
            } else if (done && completed.type !== 'date') {
                completed.type = 'date'; completed.value = chosen;
            }
            completed.disabled = !done;
            completed.required = done;
        };
        form.addEventListener('change', requireCompleted); requireCompleted();
        form.addEventListener('input', () => updateCharges(form)); updateCharges(form);
        // The browser's own scroll can leave the field hidden behind the Save bar.
        completed.addEventListener('invalid', () => setTimeout(() => completed.scrollIntoView({block: 'center'})));
    }
    dialog.addEventListener('click', event => {
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action === 'cancel') dialog.close();
        if (action === 'add-new-customer') customerDialog(repository, companyId, {contacts: isServiceReport(), name: form.elements.customer_name.value.trim(), onSaved: saved => {
            if (!dialog.open) return;
            fillCustomer(form, saved); showError(form, '');
        }});
        if (action === 'add-component') dialog.querySelector('[data-components]').insertAdjacentHTML('beforeend', componentRow());
        if (action === 'remove-component') event.target.closest('.component-row').remove();
        if (action === 'edit-discount') {
            const panel = dialog.querySelector('.charge-discount');
            panel.hidden = !panel.hidden;
            event.target.closest('[data-action]').setAttribute('aria-expanded', String(!panel.hidden));
            if (!panel.hidden) panel.querySelector('input').focus();
        }
        if (action === 'add-component' || action === 'remove-component') updateCharges(form);
    });
    form.onsubmit = event => {
        event.preventDefault();
        submitForm(form, async () => {
            if (generation !== state.generation) throw new Error('The workspace changed. Reopen this form.');
            if (isOrder) await requireCustomer(form, companyId, record);
            // Read after the check above, which may have filled in the customer.
            // A disabled fieldset is left out of FormData, so enable it while reading.
            const fieldset = form.querySelector('fieldset');
            fieldset.disabled = false;
            const values = Object.fromEntries(new FormData(form));
            fieldset.disabled = true;
            let payload;
            if (isOrder) {
                payload = Object.fromEntries(['order_number','customer_name','phone','email','device','issue','status','date_received'].map(key => [key, values[key].trim()]));
                payload.end_date = values.end_date || null;
                payload.customer_id = values.customer_id || null;
                payload.customer_address = values.customer_address.trim() || null;
                if (isServiceReport()) payload.service = serviceValues(values, record);
                if (payload.status === 'completed' && !payload.end_date) throw new Error('Enter the date completed for a completed order.');
                if (payload.end_date && payload.end_date < payload.date_received) throw new Error('Completion date cannot be before the received date.');
                payload.components_changed = Array.from(form.querySelectorAll('.component-row'), readCharge);
                if (payload.components_changed.some(c => !c.name || !Number.isFinite(c.cost) || c.cost < 0)) throw new Error('Each charge needs a description and a nonnegative amount.');
            } else {
                payload = Object.fromEntries(['part_number','part_name','description','supplier','location','category'].map(key => [key, values[key].trim()]));
                for (const key of ['quantity','unit_price','min_quantity']) payload[key] = Number(values[key]);
                if (!Number.isInteger(payload.quantity) || !Number.isInteger(payload.min_quantity)) throw new Error('Stock quantities must be whole numbers.');
            }
            if (isOrder) payload.images = await images.save();
            if (!dialog.open || generation !== state.generation) throw new Error('The workspace changed. Reopen this form.');
            try { await repository.save(kind, companyId, payload, record); }
            catch (error) {
                const taken = payload.order_number;
                if (record || !isOrder || error.code !== '23505' || taken !== suggested) throw error;
                await suggestNumber();
                if (suggested === taken) throw error;
                throw new Error(`Order number ${taken} was just used. It is now ${suggested}. Press Create order again.`);
            }
            if (generation !== state.generation) return;
            dialog.close();
            state.page = 0; state.cursors = [null];
            await loadList();
        });
    };
}
function notesDialog(record) {
    if (!Array.isArray(record.updates)) throw new Error('This order has invalid notes data.');
    const companyId = company().id;
    const generation = state.generation;
    const notes = record.updates.length ? `<ol class="note-timeline">${record.updates.map(note => `<li><p>${e(note.text)}</p><small>${e([note.user, noteTime(note.date)].filter(Boolean).join(' \u00b7 '))}</small></li>`).join('')}</ol>` : '<p class="muted">No notes yet.</p>';
    const dialog = modal('Order notes', `<div class="notes-list">${notes}</div><form>${errorBox}<fieldset class="sheet-footer"><div class="note-composer"><textarea name="note" rows="1" maxlength="4000" required aria-label="Add a progress note" placeholder="Add a progress note\u2026"></textarea><button class="primary note-send" type="submit" aria-label="Save note" title="Save note"></button></div></fieldset></form>`);
    asSheet(dialog, record, 'notes-sheet');
    const form = dialog.querySelector('form');
    form.onsubmit = event => {
        event.preventDefault();
        const text = form.elements.note.value.trim();
        submitForm(form, async () => {
            if (!text) throw new Error('Enter a progress note.');
            if (generation !== state.generation) throw new Error('The workspace changed. Reopen this order.');
            const updates = [...record.updates, {text, date: new Date().toISOString(), user: state.context.profile?.display_name || auth.session.user.email}];
            await repository.save('orders', companyId, {updates}, record);
            if (generation !== state.generation) return;
            dialog.close(); await loadList();
        });
    };
}
function deleteDialog(record) {
    const kind = state.view, companyId = company().id, generation = state.generation;
    const isOrder = kind === 'orders';
    const total = isOrder && Array.isArray(record.components_changed) ? money(orderTotal(record)) : '';
    const body = isOrder
        ? `<div class="delete-confirm"><div class="delete-bin">${icon('trash')}</div><h3>Delete this order?</h3><p>This permanently removes it. You can't undo this.</p><div class="delete-card"><div><strong>${e(record.customer_name)}</strong><small>${e([record.device, record.issue, record.order_number].filter(Boolean).join(' \u00b7 '))}</small></div><strong>${e(total)}</strong></div><form>${errorBox}<fieldset><button class="delete-solid" type="submit">Delete order</button><button class="delete-keep" type="button" data-cancel>Keep order</button></fieldset></form></div>`
        : `<p>Delete <strong>${e(record.part_number)}</strong>? This permanently removes the record.</p><form>${errorBox}<fieldset><div class="dialog-footer"><button class="secondary" type="button" data-cancel>Cancel</button><button class="danger" type="submit">Delete record</button></div></fieldset></form>`;
    const dialog = modal(isOrder ? 'Delete order' : 'Delete part', body);
    if (isOrder) dialog.classList.add('action-sheet', 'delete-sheet');
    else dialog.classList.add('repair-dialog');
    dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
    const form = dialog.querySelector('form');
    form.onsubmit = event => {
        event.preventDefault();
        submitForm(form, async () => {
            if (!canAdmin() || generation !== state.generation) throw new Error('Administrator access is required.');
            await repository.remove(kind, companyId, record);
            if (generation !== state.generation) return;
            dialog.close(); await loadList();
        });
    };
}
root.addEventListener('submit', event => {
    const form = event.target;
    if (!form.matches('form[data-form]')) return;
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    if (form.dataset.form === 'search') {
        state.search = values.search.trim(); state.status = state.view === 'orders' ? state.status : ''; state.page = 0; state.cursors = [null];
        renderWorkspace(); loadList(); return;
    }
    submitForm(form, async () => {
        switch (form.dataset.form) {
            case 'login': {
                await auth.signIn(values.username, values.password);
                form.reset();
                await loadContext();
                if (state.membership && !needsSetup()) offerPasskey(auth);
                break;
            }
            case 'forgot': {
                await auth.resetPassword(values.email.trim());
                const notice = form.querySelector('[data-notice]');
                notice.hidden = false; notice.textContent = 'If an account exists for this email, a reset link will arrive shortly.';
                break;
            }
            case 'set-password': {
                if (values.password !== values.confirmation) throw new Error('The passwords do not match.');
                await auth.setPassword(values.password); form.reset(); await loadContext(); break;
            }
            case 'setup': {
                requireFilled(values, ['name', 'phone', 'company', 'business_phone', 'business_email', 'business_address']);
                const id = await repository.createCompany(values.company.trim(), values.name.trim(), values.template);
                // The company now exists. If saving the details fails, the
                // first-login screen asks for them again.
                try {
                    await repository.updateCompanyContact(id, contactValues(values));
                    await repository.completeSetup(values.name.trim(), values.phone.trim());
                    await savePicture();
                } catch { /* handled by the first-login screen */ }
                await loadContext(id);
                if (state.membership && !needsSetup()) offerPasskey(auth);
                break;
            }
            case 'welcome': {
                const id = company().id;
                requireFilled(values, ['name', 'phone', ...(canAdmin() ? ['company', 'business_phone', 'business_email', 'business_address'] : [])]);
                if (canAdmin()) {
                    if (values.company.trim() !== company().name) {
                        await repository.updateCompany(company(), values.company.trim(), company().invoice_template);
                        // Keeps a retry from failing on the old version stamp.
                        state.membership.company = await repository.company(id);
                    }
                    await repository.updateCompanyContact(id, contactValues(values));
                }
                await savePicture();
                await repository.completeSetup(values.name.trim(), values.phone.trim());
                await loadContext(id);
                if (state.membership && !needsSetup()) offerPasskey(auth);
                break;
            }
            case 'company': {
                const id = company().id;
                const generation = state.generation;
                // Read before saving: the form is disabled, so use its elements directly.
                const details = values.template === 'service_report_v1' ? await reportDetails(form, company()) : null;
                await repository.updateCompany(company(), values.name.trim(), values.template);
                await repository.updateCompanyContact(id, contactValues(values));
                if (details) await repository.updateCompanyReport(id, details);
                const updated = await repository.company(id);
                if (generation !== state.generation) return;
                state.membership.company = updated;
                renderWorkspace();
                const notice = root.querySelector('[data-notice]'); notice.hidden = false; notice.textContent = 'Company details saved.';
                break;
            }
        }
    });
});
root.addEventListener('click', async event => {
    const button = event.target.closest('button[data-action]');
    if (!button || button.disabled) return;
    const action = button.dataset.action;
    try {
        switch (action) {
            case 'password-visibility': {
                const input = button.previousElementSibling;
                const show = input.type === 'password'; input.type = show ? 'text' : 'password';
                button.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); button.title = show ? 'Hide password' : 'Show password'; break;
            }
            case 'passkey-login': {
                button.disabled = true;
                showError(root, '');
                try { await auth.signInWithPasskey(); }
                catch (error) { showError(root, passkeyMessage(error)); break; }
                markPasskeyOffered(auth);
                await loadContext(); break;
            }
            case 'forgot': forgot(); break;
            case 'login': login(); break;
            case 'logout': button.disabled = true; await auth.signOut(); break;
            case 'retry-context': await loadContext(state.membership?.company_id); break;
            case 'select-company': selectCompany(button.dataset.company); break;
            case 'clear-company-pad': companyPad?.clear(); break;
            case 'settings-tab': showSettingsTab(button.dataset.tab); break;
            case 'change-password': cancelWork(); state.rows = []; passwordSetup(); break;
            case 'navigate': {
                openView(button.dataset.view, button.dataset.status || ''); break;
            }
            case 'filter-status': {
                cancelWork(); state.status = button.dataset.status; state.page = 0; state.cursors = [null];
                renderWorkspace(); loadList(); break;
            }
            case 'new-order': await startNew('orders'); break;
            case 'add-menu': addMenu(); break;
            case 'trend-menu': trendMenu(); break;
            case 'edit-profile': editProfile(); break;
            case 'account-menu': accountMenu(); break;
            case 'refresh': await loadList(); break;
            case 'new': editor(); break;
            case 'previous': state.page--; await loadList(); break;
            case 'next': {
                const last = state.rows.at(-1); if (!last || !state.hasNext) break;
                state.cursors[++state.page] = {created_at: last.created_at, id: last.id}; await loadList(); break;
            }
            case 'detail': case 'edit': case 'notes': case 'delete': case 'invoice':
                button.disabled = true;
                await openRecord(action, button.dataset.id); break;
            case 'row-menu': orderMenu(button.dataset.id); break;
            case 'part-menu': partMenu(button.dataset.id); break;
            case 'stock': stepStock(button.dataset.id, Number(button.dataset.step)); break;
            case 'low-stock': state.lowOnly = !state.lowOnly; renderRows(); break;
        }
    } catch (error) { showError(root, error.message); }
    finally { if (button.isConnected) button.disabled = false; }
});
async function resumeSession() {
    resetData();
    const generation = state.generation;
    showLoader();
    try {
        const session = await auth.restore();
        if (generation !== state.generation) return;
        if (!session || session.passwordSetup) await finishTurn();
        if (generation !== state.generation) return;
        if (!session) login();
        else if (session.passwordSetup) passwordSetup();
        else {
            await loadContext();
            // Covers a phone that was already signed in, where no password sign-in happens.
            if (state.membership && !needsSetup()) offerPasskey(auth);
        }
    } catch (error) {
        if (generation === state.generation) login(error.message);
    }
}
async function start() {
    try {
        auth = new Auth(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
        repository = new Repository(auth);
        auth.onSignOut(() => { resetData(); login(); });
        await resumeSession();
    } catch (error) {
        authLayout(`<h1>Configuration required</h1>${errorBox}`);
        showError(root, error.message);
    }
}
// Email recovery/invite links can navigate an existing tab without a full reload.
window.addEventListener('hashchange', () => {
    const hash = new URLSearchParams(location.hash.slice(1));
    if (auth && (hash.has('access_token') || hash.has('error') || hash.has('error_description'))) resumeSession();
});
// Renew active sessions without polling business tables. Revoked sessions clear the UI.
setInterval(() => {
    if (auth?.session && document.visibilityState === 'visible') auth.token().catch(error => showError(root, error.message));
}, 30000);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && auth?.session) auth.token().catch(error => showError(root, error.message));
});
start();
