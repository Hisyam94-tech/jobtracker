import {escapeHtml as e, field, icon, submitForm} from './ui.js';

// Each user runs their own company. The server reads this id as "create a new one".
const NEW_COMPANY = '00000000-0000-0000-0000-000000000000';

function requestId() {
    const bytes=crypto.getRandomValues(new Uint8Array(16));
    bytes[6]=(bytes[6]&15)|64; bytes[8]=(bytes[8]&63)|128;
    const hex=Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

export function mountUserAdmin(container, repository, onAllowed = () => {}) {
    const lifecycle=new AbortController();
    let disposed=false;
    let submittedPayload='', id;
    async function start() {
        try {
            const allowed=await repository.isUserAdmin(lifecycle.signal);
            if (disposed || allowed !== true) return;
            onAllowed();
            container.innerHTML=`<section class="user-admin" aria-labelledby="user-admin-heading"><div class="user-admin-heading"><span class="settings-icon">${icon('shield')}</span><div><h3 id="user-admin-heading">Add users</h3><p>Available only to the admin account. Each new user gets their own company.</p></div></div><form><p class="error" data-error role="alert" hidden></p><p class="notice" data-notice role="status" hidden></p><fieldset><div class="form-grid">${field('Full name','display_name','',{required:true,max:100,autocomplete:'off'})}<label class="field"><span>Username</span><input name="username" aria-label="Username" aria-describedby="user-admin-username-help" required minlength="3" maxlength="32" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="e.g. nadia.hamid"><small id="user-admin-username-help">Unique across all companies. 3–32 letters, numbers, dots, hyphens or underscores.</small></label>${field('Email address','email','',{type:'email',required:true,max:254,autocomplete:'off'})}</div><p class="user-admin-note">An invitation email lets the user set their password. They set up their company at first login.</p><button class="primary" type="submit">${icon('plus')}Create user &amp; send invitation</button></fieldset></form></section>`;
            const form=container.querySelector('form');
            form.onsubmit=event=>{
                event.preventDefault();
                const values=Object.fromEntries(new FormData(form));
                const payload={username:values.username.trim().toLowerCase(),display_name:values.display_name.trim(),email:values.email.trim().toLowerCase(),company_id:NEW_COMPANY,role:'staff'};
                const key=JSON.stringify(payload);
                if (!id || key!==submittedPayload) { id=requestId(); submittedPayload=key; }
                container.querySelector('[data-notice]').hidden=true;
                submitForm(form,async()=>{
                    if (!payload.display_name || payload.username==='admin' || !/^[a-z0-9][a-z0-9._-]{2,31}$/.test(payload.username)) throw new Error('Enter a name and a unique username other than admin.');
                    const result=await repository.addUser({...payload,request_id:id},lifecycle.signal);
                    if (disposed) return;
                    const notice=container.querySelector('[data-notice]');
                    notice.textContent=`${result.username}: ${result.message}`; notice.hidden=false;
                    form.reset(); id=null; submittedPayload='';
                });
            };
        } catch (error) {
            if (!disposed) onAllowed();
            if (!disposed) container.innerHTML=`<p class="access-note" role="status">User management unavailable: ${e(error.message)}</p>`;
        }
    }
    start();
    return ()=>{disposed=true;lifecycle.abort();};
}
