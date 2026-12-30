"""Offline passkey checks with Chromium's virtual authenticator. Supabase is mocked.
Run: python app/tests/passkeys_test.py
"""
import base64
import functools
import http.server
import json
import threading
from playwright.sync_api import sync_playwright, expect
from browser_test import APP_ROOT, MockSupabase, QuietHandler, STAMP

def b64(value):
    return base64.urlsafe_b64encode(value).decode().rstrip('=')

class PasskeyMock(MockSupabase):
    def __init__(self):
        super().__init__()
        self.passkeys = []
        self.enabled = True

    def route(self, route):
        request = route.request
        path = request.url.split('?')[0].partition('.supabase.co')[2]
        if not path.startswith('/auth/v1/passkeys') or request.method == 'OPTIONS':
            if request.url.startswith('http://localhost'):
                if request.url.endswith('/gh-pages-config.js'):
                    return route.fulfill(content_type='application/javascript', body="window.SUPABASE_URL='https://test-project.supabase.co';window.SUPABASE_ANON_KEY='sb_publishable_offline_test';")
                return route.continue_()
            return super().route(route)
        body = request.post_data_json if request.post_data else None
        authorized = request.headers.get('authorization') == 'Bearer test-access'
        def reply(value, status=200):
            route.fulfill(status=status, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps(value))
        if not self.enabled:
            return reply({'code': 404, 'error_code': 'passkey_disabled', 'msg': 'Passkeys are disabled'}, 404)
        action = path[len('/auth/v1/passkeys'):]
        if action == '/authentication/options':
            assert not authorized
            return reply({'challenge_id': 'auth-1', 'options': {'challenge': b64(b'a' * 32), 'rpId': 'localhost', 'userVerification': 'required'}})
        if action == '/authentication/verify':
            assert not authorized and body['challenge_id'] == 'auth-1'
            assert body['credential']['id'] == self.credential_id
            assert {'clientDataJSON', 'authenticatorData', 'signature'} <= set(body['credential']['response'])
            return reply(self.session())
        assert authorized, path
        if action == '/registration/options':
            return reply({'challenge_id': 'reg-1', 'options': {'challenge': b64(b'r' * 32), 'rp': {'id': 'localhost', 'name': 'JobTracker'},
                'user': {'id': b64(b'user-1'), 'name': 'owner@example.test', 'displayName': 'Test Owner'},
                'pubKeyCredParams': [{'type': 'public-key', 'alg': -7}],
                'authenticatorSelection': {'residentKey': 'required', 'userVerification': 'required'}}})
        if action == '/registration/verify':
            assert body['challenge_id'] == 'reg-1'
            assert {'clientDataJSON', 'attestationObject'} <= set(body['credential']['response'])
            self.credential_id = body['credential']['id']
            self.passkeys = [{'id': 'pk-1', 'created_at': STAMP}]
            return reply(self.passkeys[0])
        if request.method == 'PATCH':
            self.passkeys[0]['friendly_name'] = body['friendly_name']
            return reply(self.passkeys[0])
        if request.method == 'DELETE':
            assert action == '/pk-1'
            self.passkeys = []
            return route.fulfill(status=204, headers={'Access-Control-Allow-Origin': '*'})
        assert request.method == 'GET' and action == ''
        return reply(self.passkeys)

def run():
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(QuietHandler, directory=str(APP_ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for native in [True, False]:
            context = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
            if not native:
                # Exercise the fallbacks used by browsers without the JSON helpers.
                context.add_init_script("delete PublicKeyCredential.parseCreationOptionsFromJSON; delete PublicKeyCredential.parseRequestOptionsFromJSON; delete PublicKeyCredential.prototype.toJSON;")
            mock = PasskeyMock()
            context.route('**/*', mock.route)
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            cdp = context.new_cdp_session(page)
            cdp.send('WebAuthn.enable')
            cdp.send('WebAuthn.addVirtualAuthenticator', {'options': {'protocol': 'ctap2', 'transport': 'internal', 'hasResidentKey': True, 'hasUserVerification': True, 'isUserVerified': True, 'automaticPresenceSimulation': True}})
            page.goto(f'http://localhost:{server.server_port}/app/')
            button = page.get_by_role('button', name='Sign in with Face ID or passkey')
            expect(button.locator('svg')).to_be_visible()
            expect(button).to_have_text('')
            mock.enabled = False
            button.click()
            expect(page.get_by_role('alert')).to_have_text('Passkeys are not turned on yet. Use your password.')
            expect(button).to_be_enabled()
            mock.enabled = True
            page.get_by_label('Username', exact=True).fill('test.owner')
            page.get_by_label('Password', exact=True).fill('correct-password')
            page.get_by_role('button', name='Sign in', exact=True).click()
            # The one-time offer after a password sign-in.
            offer = page.locator('dialog')
            expect(offer.get_by_text('Set up Face ID?')).to_be_visible()
            offer.get_by_role('button', name='Not now').click()
            page.get_by_role('button',name='Account menu',exact=True).click();page.get_by_role('button',name='Sign out',exact=True).click()
            page.get_by_label('Username', exact=True).fill('test.owner')
            page.get_by_label('Password', exact=True).fill('correct-password')
            page.get_by_role('button', name='Sign in', exact=True).click()
            expect(page.get_by_role('heading', name='Overview')).to_be_visible()
            expect(page.locator('dialog')).to_have_count(0)
            page.evaluate('localStorage.clear()')
            page.get_by_role('button',name='Account menu',exact=True).click();page.get_by_role('button',name='Sign out',exact=True).click()
            page.get_by_label('Username', exact=True).fill('test.owner')
            page.get_by_label('Password', exact=True).fill('correct-password')
            page.get_by_role('button', name='Sign in', exact=True).click()
            offer.get_by_role('button', name='Set up').click()
            expect(offer).to_have_count(0)
            assert mock.passkeys
            # A reload while already signed in offers it too, until answered.
            page.evaluate('localStorage.clear()')
            page.reload()
            offer.get_by_role('button', name='Not now').click()
            page.reload()
            expect(page.get_by_role('heading', name='Overview')).to_be_visible()
            expect(offer).to_have_count(0)
            page.get_by_role('button',name='Account menu',exact=True).click();page.get_by_role('button',name='Settings',exact=True).click()
            page.get_by_role('tab', name='My account').click()
            expect(page.locator('.passkey-list strong')).to_have_count(1)
            assert mock.passkeys[0]['friendly_name']
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            page.get_by_role('button',name='Account menu',exact=True).click();page.get_by_role('button',name='Sign out',exact=True).click()
            button.click()
            expect(page.get_by_role('heading', name='Overview')).to_be_visible()
            page.get_by_role('button',name='Account menu',exact=True).click();page.get_by_role('button',name='Settings',exact=True).click()
            page.get_by_role('tab', name='My account').click()
            page.locator('.passkey-list').get_by_role('button', name='Remove').click()
            page.get_by_role('button', name='Remove passkey').click()
            expect(page.get_by_text('No passkeys yet.')).to_be_visible()
            assert not errors, errors
            context.close()
            print('PASS: passkey add, sign in, remove and disabled message,', 'native JSON' if native else 'fallback', flush=True)

        context = browser.new_context(viewport={'width': 1440, 'height': 900})
        context.route('**/*', PasskeyMock().route)
        page = context.new_page()
        page.goto(f'http://localhost:{server.server_port}/app/')
        expect(page.get_by_role('button', name='Sign in', exact=True)).to_be_visible()
        expect(page.get_by_role('button', name='Sign in with Face ID or passkey')).to_have_count(0)
        page.get_by_label('Username', exact=True).fill('test.owner')
        page.get_by_label('Password', exact=True).fill('correct-password')
        page.get_by_role('button', name='Sign in', exact=True).click()
        page.locator('.sidebar nav button[data-view=settings]').click()
        page.get_by_role('tab', name='My account').click()
        expect(page.get_by_text('No passkeys yet.')).to_be_visible()
        expect(page.get_by_role('button', name='Add a passkey on this device')).to_have_count(0)
        context.close()
        print('PASS: computers get username and password only', flush=True)
        browser.close()
    server.shutdown()

if __name__ == '__main__':
    run()
