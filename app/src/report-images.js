// Shrinks pictures that are embedded in the service report.
async function draw(blob, longest, type, quality) {
    const url = URL.createObjectURL(blob);
    try {
        const image = new Image(); image.src = url;
        await image.decode();
        const scale = Math.min(1, longest / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (type === 'image/jpeg') { context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL(type, quality);
    } finally { URL.revokeObjectURL(url); }
}
export const reportPhoto = blob => draw(blob, 900, 'image/jpeg', 0.82);
// The logo is stored with the company, so it has to stay small.
export async function readLogo(file) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) throw new Error('Choose a PNG, JPG or WebP logo up to 5 MB.');
    let data = await draw(file, 480, 'image/png').catch(() => { throw new Error('The logo could not be read as an image.'); });
    if (data.length > 150000) data = await draw(file, 480, 'image/jpeg', 0.85);
    if (data.length > 150000) throw new Error('This logo is too detailed. Choose a simpler or smaller image.');
    return data;
}
// The company stamp is stored with the company too, so keep it smaller than the logo.
export async function readStamp(file) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) throw new Error('Choose a PNG, JPG or WebP stamp up to 5 MB.');
    let data = await draw(file, 300, 'image/png').catch(() => { throw new Error('The stamp could not be read as an image.'); });
    if (data.length > 60000) data = await draw(file, 300, 'image/jpeg', 0.85);
    if (data.length > 60000) data = await draw(file, 220, 'image/jpeg', 0.7);
    if (data.length > 60000) throw new Error('This stamp photo is too detailed. Crop it closer and try again.');
    return data;
}
