// Technician signing screen for the service report. Pictures are kept with the order's other
// private images; only their storage references are saved on the order.
import {escapeHtml as e, modal, showError, submitForm} from './ui.js';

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

// `images` uploads and previews; `save` stores the reference on the order.
export function signaturesDialog(order, images, save) {
    const saved = order.service?.signatures || {};
    const current = saved.technician ? `<div class="signed" data-signed><img alt="Saved technician's signature" data-preview><button type="button" class="text-button" data-remove>Remove</button></div>` : '';
    const dialog = modal('Signature - ' + order.order_number, `<form><p class="error" data-error role="alert" hidden></p><fieldset><p class="muted small">Sign with a finger. Draw again to replace a saved signature.</p><section class="signature-field"><h3>Technician's signature</h3>${current}<canvas width="600" height="220" data-pad aria-label="Technician's signature drawing area"></canvas><button type="button" class="text-button" data-clear>Clear</button></section><div class="dialog-footer"><button class="secondary" type="button" data-cancel>Cancel</button><button class="primary" type="submit">Save signature</button></div></fieldset></form>`);
    dialog.classList.add('signature-dialog');
    const form = dialog.querySelector('form');
    const pad = signaturePad(dialog.querySelector('[data-pad]'));
    let removed = false, uploaded = null, url = '';
    if (saved.technician) images.preview(saved.technician).then(blob => {
        const image = dialog.querySelector('[data-preview]');
        if (image && dialog.open) image.src = url = URL.createObjectURL(blob);
    }).catch(error => { if (dialog.open) showError(form, 'The saved signature could not be loaded: ' + error.message); });
    dialog.addEventListener('close', () => { if (url) URL.revokeObjectURL(url); }, {once: true});
    dialog.addEventListener('click', event => {
        if (event.target.closest('[data-cancel]')) return dialog.close();
        if (event.target.closest('[data-clear]')) { pad.clear(); uploaded = null; }
        if (event.target.closest('[data-remove]')) { removed = true; dialog.querySelector('[data-signed]').remove(); }
    });
    form.onsubmit = event => {
        event.preventDefault();
        submitForm(form, async () => {
            if (!pad.drawn && !removed) throw new Error('Sign first.');
            const next = {...saved};
            if (removed) delete next.technician;
            if (pad.drawn) {
                // Kept for a retry if saving the order fails.
                uploaded ||= {...await images.upload(pad.file('technician-signature.png')), signed_at: new Date().toISOString()};
                next.technician = uploaded;
            }
            if (!dialog.open) return;
            await save({...(order.service || {}), signatures: next});
            dialog.close();
        });
    };
}
