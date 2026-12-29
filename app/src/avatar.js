// Profile picture: private per-user storage, shrunk in the browser before upload.
import {icon} from './ui.js';

const BUCKET = 'jobtracker-avatars';
const SIZE = 256;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const previews = new Map();

async function request(auth, path, options) {
    const epoch = auth.epoch;
    const result = await auth.request('/storage/v1/object/' + path, {...options, token: await auth.token()});
    if (epoch !== auth.epoch) throw new Error('The session changed.');
    return result;
}
export async function avatarUrl(auth, path) {
    if (!path) return '';
    if (!previews.has(path)) previews.set(path, URL.createObjectURL(await request(auth, 'authenticated/' + BUCKET + '/' + path, {responseType: 'blob'})));
    return previews.get(path);
}
// Square-crops the middle of the photo. Re-encoding also drops location metadata.
async function shrink(file) {
    if (!TYPES.includes(file.type) || file.size > 15 * 1024 * 1024) throw new Error('Choose a JPG, PNG or WebP picture up to 15 MB.');
    const image = new Image();
    const source = URL.createObjectURL(file);
    try {
        image.src = source;
        await image.decode().catch(() => { throw new Error('That file could not be read as a picture.'); });
        const side = Math.min(image.naturalWidth, image.naturalHeight);
        const canvas = Object.assign(document.createElement('canvas'), {width: SIZE, height: SIZE});
        const paint = canvas.getContext('2d');
        paint.fillStyle = '#fff';
        paint.fillRect(0, 0, SIZE, SIZE);
        paint.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE);
        return await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('The picture could not be processed.')), 'image/jpeg', 0.85));
    } finally { URL.revokeObjectURL(source); }
}

export const pictureField = () => `<div class="picture-field"><span class="picture-preview" data-picture>${icon('user')}</span><label class="picture-choose"><strong>Profile picture</strong><span>Optional. Tap to choose a photo.</span><input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Profile picture"></label></div><p class="error" data-picture-error role="alert" hidden></p>`;

// Returns an upload function that resolves to the new path, or null if nothing was chosen.
export function mountPicture(container, auth, currentPath) {
    const preview = container.querySelector('[data-picture]');
    const input = container.querySelector('.picture-field input');
    const errorBox = container.querySelector('[data-picture-error]');
    let chosen = null;
    const show = url => { const image = new Image(); image.alt = ''; image.src = url; preview.replaceChildren(image); };
    avatarUrl(auth, currentPath).then(url => { if (url && !chosen) show(url); }).catch(() => {});
    input.addEventListener('change', async () => {
        const file = input.files[0];
        if (!file) return;
        errorBox.hidden = true;
        try { chosen = await shrink(file); show(URL.createObjectURL(chosen)); }
        catch (error) { chosen = null; errorBox.textContent = error.message; errorBox.hidden = false; }
    });
    return async () => {
        if (!chosen) return null;
        const name = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
        const path = `${auth.session.user.id}/${name}.jpg`;
        await request(auth, BUCKET + '/' + path, {method: 'POST', body: chosen, rawBody: true,
            headers: {'Content-Type': 'image/jpeg', 'x-upsert': 'false'}});
        return path;
    };
}
export async function removeAvatar(auth, path) {
    // A leftover old picture is harmless, so failure here is ignored.
    if (path) await request(auth, BUCKET + '/' + path, {method: 'DELETE'}).catch(() => {});
}
