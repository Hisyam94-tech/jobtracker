import {escapeHtml as e, field, icon, modal, showError, submitForm} from './ui.js';

const searchIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>';
const callIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>';
const chatIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 21l1.7-5A8.5 8.5 0 1 1 8 19.3L3 21"/><path d="M9 9c0 4 2 6 6 6l1-1.5-2-1-1 .8c-1-.4-2-1.4-2.4-2.3l.8-1-1-2z"/></svg>';
// One search box: an @ means an email, digits mean a phone number, anything else is a name.
export const searchFieldFor = text => text.includes('@') ? 'email' : /^\+?[\d\s()-]+$/.test(text) ? 'phone' : 'customer_name';
// WhatsApp needs the country code; a number starting with 0 is taken to be Malaysian.
export function whatsappNumber(phone) {
    const text = String(phone || '').trim(), digits = text.replace(/\D/g, '');
    const full = !text.startsWith('+') && digits.startsWith('0') ? '6' + digits : digits;
    return full.length >= 9 && full.length <= 15 ? full : '';
}
function customerCard(row, index) {
    const name = e(row.customer_name), dial = String(row.phone || '').replace(/[^\d+]/g, ''), chat = whatsappNumber(row.phone);
    const letters = String(row.customer_name || '').trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0] || '').join('').toUpperCase();
    const call = dial ? `<a href="tel:${e(dial)}" aria-label="Call ${name}">${callIcon}Call</a>` : '';
    const message = chat ? `<a class="customer-whatsapp" href="https://wa.me/${chat}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp ${name}">${chatIcon}WhatsApp</a>` : '';
    return `<article class="customer-card"><div class="customer-top"><span class="customer-avatar tone-${index % 4}" aria-hidden="true">${e(letters || '?')}</span><div class="customer-copy"><h4>${name}</h4><p>${e(row.phone)}</p>${row.email ? `<p>${e(row.email)}</p>` : ''}${row.address ? `<p class="customer-address">${e(row.address)}</p>` : ''}</div><button class="icon-button" type="button" data-customer-action="edit" data-index="${index}" aria-label="Edit ${name}">${icon('edit')}</button></div>${call || message ? `<div class="customer-actions">${call}${message}</div>` : ''}</article>`;
}
export const customersHtml = () => `<section class="customer-settings" aria-labelledby="customers-heading"><div class="customer-heading"><h3 id="customers-heading">Customers</h3><span class="customer-count" data-customer-count hidden></span><button type="button" class="primary" data-customer-action="add">${icon('plus')}Add customer</button></div><form class="customer-search" role="search"><input name="search_text" type="search" maxlength="100" aria-label="Search customers" placeholder="Search name, phone or email"><button type="submit" aria-label="Search">${searchIcon}</button></form><p class="error" data-error role="alert" hidden></p><p class="notice" data-customer-notice role="status" hidden></p><div class="customer-list" aria-live="polite"></div><div class="customer-pagination"><span data-customer-page></span><div><button type="button" class="secondary" data-customer-action="previous" disabled>Previous</button><button type="button" class="secondary" data-customer-action="next" disabled>Next</button></div></div></section>`;

// Also used by the repair order form when the customer is not saved yet.
export function customerDialog(repository, company, {record = null, name = '', contacts = false, onSaved}) {
    const row = record || {customer_name: name};
    const dialog = modal(record ? 'Edit customer' : 'Add customer', `<form><p class="error" data-error role="alert" hidden></p><fieldset><div class="form-grid">${field('Customer name', 'customer_name', row.customer_name, {required:true,max:100,autocomplete:'name'})}${field('Phone number', 'phone', row.phone, {required:true,max:40,type:'tel',autocomplete:'tel'})}${field('Email (optional)', 'email', row.email, {max:254,type:'email',autocomplete:'email',wide:true})}<label class="field wide"><span>Address (optional)</span><textarea aria-label="Address (optional)" name="address" rows="3" maxlength="1000" autocomplete="street-address">${e(row.address)}</textarea></label>${contacts ? field('Contact person (optional)', 'contact_person', row.contact_person, {max:100}) + field('Contact phone (optional)', 'contact_phone', row.contact_phone, {max:40,type:'tel'}) : ''}</div><div class="dialog-footer"><button class="secondary" type="button" data-customer-cancel>Cancel</button><button class="primary" type="submit">${record ? 'Save customer' : 'Add customer'}</button></div></fieldset></form>`);
    dialog.classList.add('customer-dialog', 'repair-dialog');
    const saving = new AbortController();
    dialog.addEventListener('close', () => { saving.abort(); }, {once:true});
    dialog.querySelector('[data-customer-cancel]').onclick = () => dialog.close();
    const form = dialog.querySelector('form');
    form.onsubmit = event => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(form));
        submitForm(form, async () => {
            const payload = {customer_name:values.customer_name.trim(), phone:values.phone.trim(), email:values.email.trim() || null, address:values.address.trim() || null};
            if (contacts) Object.assign(payload, {contact_person:values.contact_person.trim() || null, contact_phone:values.contact_phone.trim() || null});
            if (!payload.customer_name || !payload.phone) throw new Error('Enter a customer name and phone number.');
            const saved = await repository.saveCustomer(company, payload, record, saving.signal);
            if (!dialog.open) return;
            dialog.close();
            await onSaved(saved);
        });
    };
    return dialog;
}

export function mountCustomers(container, repository, company, {contacts = false} = {}) {
    let disposed = false, version = 0, controller, editDialog;
    let page = 0, cursors = [null], rows = [], hasNext = false, search = '', searchField = 'customer_name';
    const list = container.querySelector('.customer-list');
    const previous = container.querySelector('[data-customer-action=previous]');
    const next = container.querySelector('[data-customer-action=next]');
    const notice = container.querySelector('[data-customer-notice]');
    const count = container.querySelector('[data-customer-count]');
    async function load() {
        controller?.abort(); controller = new AbortController();
        const current = ++version;
        previous.disabled = true; next.disabled = true; rows = [];
        list.innerHTML = '<p class="customer-empty" role="status">Loading customers...</p>';
        container.querySelector('[data-customer-page]').textContent = '';
        showError(container, '');
        count.hidden = true;
        try {
            const result = await repository.customers(company, {search, field: searchField, cursor: cursors[page], signal: controller.signal});
            if (disposed || current !== version) return;
            rows = result.rows; hasNext = result.hasNext;
            list.innerHTML = rows.length ? rows.map(customerCard).join('') : `<p class="customer-empty">${search ? 'No matching customers. Try a different search.' : 'No customers yet. Add your first customer.'}</p>`;
            // The count is only exact when everything fits on one page.
            count.textContent = rows.length; count.hidden = page > 0 || hasNext;
            previous.disabled = page === 0; next.disabled = !hasNext;
            container.querySelector('[data-customer-page]').textContent = `Page ${page + 1} · ${rows.length} customer${rows.length === 1 ? '' : 's'}`;
        } catch (error) {
            if (disposed || current !== version) return;
            list.innerHTML = ''; showError(container, error.message);
            previous.disabled = page === 0;
        }
    }
    function edit(record = null) {
        if (disposed || editDialog?.open) return;
        const dialog = customerDialog(repository, company, {record, contacts, onSaved: async () => {
            page = 0; cursors = [null];
            search = ''; container.querySelector('[name=search_text]').value = '';
            notice.textContent = record ? 'Customer updated.' : 'Customer added.'; notice.hidden = false;
            await load();
        }});
        editDialog = dialog;
        dialog.addEventListener('close', () => { if (editDialog === dialog) editDialog = null; }, {once:true});
    }
    container.querySelector('.customer-search').onsubmit = event => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        search = String(values.get('search_text')).trim(); searchField = searchFieldFor(search);
        page = 0; cursors = [null]; notice.hidden = true; load();
    };
    // Clearing the box brings the whole list back.
    container.querySelector('[name=search_text]').addEventListener('input', event => {
        if (event.target.value || !search) return;
        search = ''; page = 0; cursors = [null]; load();
    });
    container.addEventListener('click', event => {
        const button = event.target.closest('[data-customer-action]');
        if (!button || button.disabled || disposed) return;
        switch (button.dataset.customerAction) {
            case 'add': edit(); break;
            case 'edit': if (rows[Number(button.dataset.index)]) edit(rows[Number(button.dataset.index)]); break;
            case 'previous': if (page) { page--; load(); } break;
            case 'next': {
                const last = rows.at(-1);
                if (hasNext && last) { cursors[++page] = {created_at:last.created_at, id:last.id}; load(); }
                break;
            }
        }
    });
    load();
    return () => { disposed = true; version++; controller?.abort(); editDialog?.close(); };
}
