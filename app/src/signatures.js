// The signing pad for the company's saved signature.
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
