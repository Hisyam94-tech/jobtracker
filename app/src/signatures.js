// Signing screen for the service report. Pictures are kept with the order's other
// private images; only their storage references are saved on the order.
import {escapeHtml as e, modal, showError, submitForm} from './ui.js';
import {reportPhoto} from './report-images.js?v=2';

export const SIGNATURES = Object.freeze({customer: "Customer's signature", stamp: "Customer's company stamp", technician: "Technician's signature"});

function toFile(dataUrl, name) {
    const [head, body] = dataUrl.split(',');
    const type = head.slice(5, head.indexOf(';'));
    return new File([Uint8Array.from(atob(body), char => char.charCodeAt(0))], name, {type});
}
export function signaturePad(canvas) {
    const context = canvas.getContext('2d');
    context.lineWidth = 4; context.lineCap = 'round'; context.lineJoin = 'round'; context.strokeStyle = '#111';
    let last = null, drawn = false;
    const point = event => {
        const box = canvas.getBoundingClientRect();
        return [(event.clientX - box.left) * canvas.width / box.width, (event.clientY - box.top) * canvas.height / box.height];
    };
    const line = next => { context.beginPath(); context.moveTo(...last); context.lineTo(...next); context.stroke(); last = next; drawn = true; };
    canvas.addEventListener('pointerdown', event => { event.preventDefault(); canvas.setPointerCapture(event.pointerId); last = point(event); });
    canvas.addEventListener('pointermove', event => { if (last) line(point(event)); });
    for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { last = null; });
    return {
        get drawn() { return drawn; },
        clear() { context.clearRect(0, 0, canvas.width, canvas.height); drawn = false; },
        file: name => toFile(canvas.toDataURL('image/png'), name),
        data: () => canvas.toDataURL('image/png')
    };
}

// `images` uploads and previews; `save` stores the references on the order.
export function signaturesDialog(order, images, save) {
    const saved = order.service?.signatures || {};
    const current = key => saved[key] ? `<div class="signed" data-signed="${key}"><img alt="Saved ${e(SIGNATURES[key].toLowerCase())}" data-preview="${key}"><button type="button" class="text-button" data-remove="${key}">Remove</button></div>` : '';
    const pad = key => `<section class="signature-field"><h3>${e(SIGNATURES[key])}</h3>${current(key)}<canvas width="600" height="220" data-pad="${key}" aria-label="${e(SIGNATURES[key])} drawing area"></canvas><button type="button" class="text-button" data-clear="${key}">Clear</button></section>`;
    const stamp = `<section class="signature-field"><h3>${e(SIGNATURES.stamp)}</h3>${current('stamp')}<label class="field"><span>Photo of the stamp (optional)</span><input type="file" name="stamp" accept="image/png,image/jpeg,image/webp"></label></section>`;
    const dialog = modal('Signatures - ' + order.order_number, `<form><p class="error" data-error role="alert" hidden></p><fieldset><p class="muted small">Sign with a finger. Draw again to replace a saved signature.</p>${pad('customer')}${stamp}${pad('technician')}<div class="dialog-footer"><button class="secondary" type="button" data-cancel>Cancel</button><button class="primary" type="submit">Save signatures</button></div></fieldset></form>`);
    dialog.classList.add('signature-dialog');
    const form = dialog.querySelector('form');
    const pads = {customer: signaturePad(dialog.querySelector('[data-pad=customer]')), technician: signaturePad(dialog.querySelector('[data-pad=technician]'))};
    const removed = new Set(), uploaded = {}, urls = [];
    for (const key of Object.keys(SIGNATURES)) {
        if (!saved[key]) continue;
        images.preview(saved[key]).then(blob => {
            const image = dialog.querySelector(`[data-preview="${key}"]`);
            if (!image || !dialog.open) return;
            urls.push(image.src = URL.createObjectURL(blob));
        }).catch(error => { if (dialog.open) showError(form, 'A saved signature could not be loaded: ' + error.message); });
    }
    dialog.addEventListener('close', () => urls.forEach(url => URL.revokeObjectURL(url)), {once: true});
    dialog.addEventListener('click', event => {
        if (event.target.closest('[data-cancel]')) return dialog.close();
        const clear = event.target.closest('[data-clear]')?.dataset.clear;
        if (clear) { pads[clear].clear(); delete uploaded[clear]; }
        const remove = event.target.closest('[data-remove]')?.dataset.remove;
        if (remove) { removed.add(remove); dialog.querySelector(`[data-signed="${remove}"]`).remove(); }
    });
    form.onsubmit = event => {
        event.preventDefault();
        const stampFile = form.elements.stamp.files[0];
        submitForm(form, async () => {
            const next = {...saved};
            for (const key of removed) delete next[key];
            const fresh = {};
            for (const [key, value] of Object.entries(pads)) if (value.drawn) fresh[key] = value.file(key + '-signature.png');
            if (stampFile) {
                const small = await reportPhoto(stampFile).catch(() => { throw new Error('The stamp photo could not be read as an image.'); });
                fresh.stamp = toFile(small, 'stamp.jpg');
            }
            if (!Object.keys(fresh).length && !removed.size) throw new Error('Sign or add a stamp photo first.');
            for (const [key, file] of Object.entries(fresh)) {
                next[key] = await images.upload(file);
                if (key !== 'stamp') next[key].signed_at = new Date().toISOString();
            }
            if (!dialog.open) return;
            await save({...(order.service || {}), signatures: next});
            dialog.close();
        });
    };
}
