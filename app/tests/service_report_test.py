"""Service report style: settings, order fields, report layout. All traffic mocked."""
import base64
import functools
import http.server
import json
import threading
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect
from browser_test import MockSupabase, QuietHandler, APP_ROOT, COMPANY, USER

PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=')
CUSTOMER = '50000000-0000-4000-8000-000000000001'


class ReportMock(MockSupabase):
    def __init__(self):
        super().__init__()
        self.companies[COMPANY]['invoice_template'] = 'service_report_v1'
        self.reports = []
        self.uploads = []
        self.files = {}
        self.customers = [{'id': CUSTOMER, 'company_id': COMPANY, 'customer_name': 'Alex Tan', 'phone': '0123456789', 'email': None, 'address': '9 Sample Road'}]
        self.order.update({'customer_id': CUSTOMER, 'customer_address': '9 Sample Road',
                           'images': [{'path': f'{COMPANY}/{USER}/{"a" * 32}.png', 'name': 'a.png', 'type': 'image/png', 'size': 68, 'caption': 'Print before'}],
                           'service': {'serial_number': 'SN-1', 'warranty': 'yes', 'job_start': '14:00', 'job_end': '18:00', 'diagnostic': '1. Check\n2. Fixed',
                                       'discount': 20, 'technician_name': 'Tech One', 'technician_phone': '0111'},
                           'components_changed': [{'name': 'Cap', 'qty': 3, 'unit_price': 10, 'cost': 30}]})

    def route(self, route):
        request = route.request
        url = urlparse(request.url)
        if url.hostname == 'test-project.supabase.co' and request.method != 'OPTIONS':
            headers = {'Access-Control-Allow-Origin': '*'}

            def reply(value):
                route.fulfill(content_type='application/json', headers=headers, body=json.dumps(value))
            if url.path == '/rest/v1/rpc/jobtracker_update_company_report':
                body = request.post_data_json
                self.reports.append(body['details'])
                self.companies[COMPANY]['report_details'] = body['details']
                return reply(None)
            if url.path.startswith('/storage/v1/object/jobtracker-repair-images/') and request.method == 'POST':
                self.uploads.append((url.path, request.headers['content-type']))
                self.files[url.path.split('jobtracker-repair-images/')[1]] = (request.headers['content-type'], request.post_data_buffer)
                return reply({'Key': url.path})
            if url.path == '/rest/v1/jobtracker_customers' and request.method == 'GET':
                assert parse_qs(url.query)['select'] == ['contact_person,contact_phone']
                return reply([{'contact_person': 'Ms Contact', 'contact_phone': '0199999999'}])
            if url.path.startswith('/storage/v1/object/authenticated/jobtracker-repair-images/'):
                kind, data = self.files.get(url.path.split('jobtracker-repair-images/')[1], ('image/png', PNG))
                return route.fulfill(content_type=kind, headers=headers, body=data)
        super().route(route)


def run():
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(QuietHandler, directory=str(APP_ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            context = browser.new_context(viewport={'width': 390, 'height': 844})
            mock = ReportMock()
            context.route('**/*', mock.route)
            page = context.new_page()
            page.set_default_timeout(10000)
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(f'http://127.0.0.1:{server.server_port}/app/')
            page.get_by_label('Username', exact=True).fill('test.owner')
            page.get_by_label('Password', exact=True).fill('correct-password')
            page.get_by_role('button', name='Sign in', exact=True).click()
            expect(page.get_by_role('heading', name='Overview')).to_be_visible()

            page.get_by_role('button', name='Company settings', exact=True).click()
            page.locator('[name=logo_file]').set_input_files({'name': 'logo.png', 'mimeType': 'image/png', 'buffer': PNG})
            page.get_by_label('Registration number').fill('2022-0001')
            page.get_by_label('Remarks').fill('Cash terms only.')
            page.get_by_label('Bank name').fill('Test Bank')
            page.get_by_label('Account number').fill('000111')
            pad = page.locator('[data-company-pad]')
            pad.scroll_into_view_if_needed()
            box = pad.bounding_box()
            page.mouse.move(box['x'] + 30, box['y'] + box['height'] * .6)
            page.mouse.down()
            for step in range(1, 9):
                page.mouse.move(box['x'] + 30 + step * 28, box['y'] + box['height'] * (.3 if step % 2 else .7))
            page.mouse.up()
            page.locator('[name=stamp_file]').set_input_files({'name': 'stamp.png', 'mimeType': 'image/png', 'buffer': PNG})
            page.screenshot(path=str(Path(__file__).parent / 'company-signature.png'))
            page.get_by_role('button', name='Save company details', exact=True).click()
            expect(page.get_by_text('Company details saved.', exact=True)).to_be_visible()
            assert mock.reports[-1]['logo'].startswith('data:image/png;base64,') and mock.reports[-1]['bank_name'] == 'Test Bank'
            expect(page.locator('.report-logo')).to_be_visible()
            assert mock.reports[-1]['signature'].startswith('data:image/png;base64,') and mock.reports[-1]['stamp'].startswith('data:image/png;base64,')
            # Saving again without touching them keeps both.
            page.get_by_role('button', name='Save company details', exact=True).click()
            expect(page.get_by_text('Company details saved.', exact=True)).to_be_visible()
            assert mock.reports[-1]['signature'] and mock.reports[-1]['stamp'] == mock.reports[0]['stamp']

            page.locator('.mobile-tab-bar button[data-view=orders]').click()
            page.locator('.row-menu:visible').first.click()
            page.locator('dialog').get_by_role('button', name='View invoice', exact=True).click()
            report = page.frame_locator('iframe[title="Repair invoice"]')
            for text in ['Technical service report', 'No. SR: JT0001', 'Cash terms only.', 'Test Bank', 'Ms Contact', '02:00PM - 06:00PM',
                         'SN-1', 'YES', 'Discount', 'Tech One', 'Print before']:
                expect(report.locator('body')).to_contain_text(text, ignore_case=True)
            expect(report.locator('.grand-total')).to_contain_text('RM 10.00')
            expect(report.locator('.photos img')).to_have_count(1)
            expect(report.locator('.ink img')).to_have_count(2)
            page.set_viewport_size({'width': 900, 'height': 1500})
            page.locator('iframe[title="Repair invoice"]').screenshot(path=str(Path(__file__).parent / 'service-report-company.png'))
            frame = page.locator('iframe[title="Repair invoice"]').element_handle().content_frame()
            frame.wait_for_load_state()
            assert frame.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
            page.set_viewport_size({'width': 900, 'height': 1500})
            page.locator('iframe[title="Repair invoice"]').screenshot(path=str(Path(__file__).parent / 'service-report.png'))
            page.locator('.invoice-preview [data-action=close]').click()
            page.set_viewport_size({'width': 390, 'height': 844})

            # Sign with the pointer, add a stamp photo, and see both on the report.
            page.locator('.row-menu:visible').first.click()
            page.locator('dialog').get_by_role('button', name='Signatures', exact=True).click()
            signing = page.locator('.signature-dialog')
            page.get_by_role('button', name='Save signatures', exact=True).click()
            expect(signing.locator('[data-error]')).to_contain_text('first')
            for key in ['customer', 'technician']:
                pad = signing.locator(f'[data-pad={key}]')
                pad.scroll_into_view_if_needed()
                box = pad.bounding_box()
                page.mouse.move(box['x'] + 30, box['y'] + box['height'] * .6)
                page.mouse.down()
                for step in range(1, 9):
                    page.mouse.move(box['x'] + 30 + step * 28, box['y'] + box['height'] * (.3 if step % 2 else .7))
                page.mouse.up()
            signing.locator('[name=stamp]').set_input_files({'name': 'stamp.png', 'mimeType': 'image/png', 'buffer': PNG})
            assert signing.locator('.dialog-body').evaluate('el => el.scrollWidth <= el.clientWidth + 1')
            page.screenshot(path=str(Path(__file__).parent / 'signatures.png'))
            page.get_by_role('button', name='Save signatures', exact=True).click()
            expect(signing).to_have_count(0)
            assert sorted(kind for _, kind in mock.uploads) == ['image/jpeg', 'image/png', 'image/png'], mock.uploads
            assert set(mock.order['service']['signatures']) == {'customer', 'stamp', 'technician'}
            assert mock.order['service']['serial_number'] == 'SN-1'
            page.locator('.row-menu:visible').first.click()
            page.locator('dialog').get_by_role('button', name='View invoice', exact=True).click()
            expect(report.locator('.ink img')).to_have_count(4)
            # The drawn signature, not a blank picture, reaches the report.
            assert report.locator('.ink img.sign').first.evaluate('''image => {
                const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
                const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
                const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
                return image.naturalWidth === 600 && pixels.some((value, index) => index % 4 === 0 && value < 80);
            }''')
            page.set_viewport_size({'width': 900, 'height': 1500})
            page.locator('iframe[title="Repair invoice"]').screenshot(path=str(Path(__file__).parent / 'service-report-signed.png'))
            page.locator('.invoice-preview [data-action=close]').click()
            page.set_viewport_size({'width': 390, 'height': 844})

            # Tapping the order card offers signing too.
            page.locator('.compact-order').first.click()
            page.locator('dialog').get_by_role('button', name='Signatures', exact=True).click()
            expect(page.locator('.signature-dialog')).to_be_visible()
            expect(page.locator('.signed img')).to_have_count(3)
            page.locator('.signature-dialog [data-cancel]').click()

            page.locator('.mobile-tab-bar [data-action=add-menu]').click()
            page.get_by_role('button', name='New order', exact=True).click()
            dialog = page.locator('.repair-dialog')
            page.get_by_label('Customer name', exact=True).fill('Alex Tan')
            page.get_by_label('Device', exact=True).fill('Printer')
            page.get_by_label('Issue description', exact=True).fill('Blurry print')
            page.get_by_label('Serial no. (optional)').fill('SN-9')
            page.get_by_label('Discount (RM)').fill('5')
            page.get_by_role('button', name='+ Add charge').click()
            page.get_by_label('Description', exact=True).fill('Cap')
            page.get_by_label('Qty').fill('2')
            page.get_by_label('Unit price (RM)').fill('12.50')
            assert dialog.locator('.dialog-body').evaluate('el => el.scrollWidth <= el.clientWidth + 1')
            page.get_by_role('button', name='Create order', exact=True).click()
            expect(dialog).to_have_count(0)
            saved = mock.created[-1]
            assert saved['components_changed'] == [{'name': 'Cap', 'qty': 2, 'unit_price': 12.5, 'cost': 25}], saved
            assert saved['service']['serial_number'] == 'SN-9' and saved['service']['discount'] == 5, saved
            assert not errors, errors
            browser.close()
            print('PASS: service report settings, layout, discount total, photos and order fields')
    finally:
        server.shutdown()


if __name__ == '__main__':
    run()
