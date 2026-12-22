// Regression tests for GHSA-pc7f-m3w3-5qf9: path traversal and missing auth on ur_base admin routes.
const should = require('should');
const proxyquire = require('proxyquire');
const express = require('express');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const staticRoot = path.resolve(__dirname, '../../static');
const testDirName = '__ur_base_spec__';
const testDir = path.join(staticRoot, testDirName);

describe('ur_base admin routes', function () {
    let server, port, outsideDir, outsideFile, authEnabled, staticBackup;

    // Traversal from staticRoot to an absolute path, as an attacker would send it.
    const up = (abs) => '../'.repeat(20) + abs.replace(/^[\/\\]+/, '');

    function request(method, urlPath, { body, auth, raw } = {}) {
        return new Promise((resolve, reject) => {
            const headers = {};
            let data;
            if (body !== undefined) {
                data = raw ? body.data : JSON.stringify(body);
                headers['Content-Type'] = raw ? body.type : 'application/json';
                headers['Content-Length'] = Buffer.byteLength(data);
            }
            if (auth) {
                headers['Authorization'] = 'Bearer test';
            }
            const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers }, (res) => {
                let text = '';
                res.on('data', (c) => (text += c));
                res.on('end', () => resolve({ status: res.statusCode, text }));
            });
            req.on('error', reject);
            req.setTimeout(3000, () => req.destroy(new Error(`${method} ${urlPath} timed out`)));
            if (data !== undefined) {
                req.write(data);
            }
            req.end();
        });
    }

    before(function (done) {
        // If a regression ever lets a request escape, keep the real static folder recoverable.
        staticBackup = fs.mkdtempSync(path.join(os.tmpdir(), 'ur-base-static-'));
        fs.cpSync(staticRoot, staticBackup, { recursive: true });
        const app = express();
        app.use(express.json());
        app.use(express.urlencoded({ extended: true }));
        const RED = {
            settings: {},
            httpAdmin: app,
            nodes: { registerType() {}, createNode() {} },
            library: { register() {} },
            auth: {
                // Mimics Node-RED: a no-op when adminAuth is off, 401 without credentials when on.
                needsPermission: () => (req, res, next) =>
                    !authEnabled || req.headers.authorization ? next() : res.sendStatus(401),
            },
        };
        proxyquire('../../nodes/ur_base', {
            '../ui': Object.assign(() => ({ addBaseConfig() {} }), { '@noCallThru': true }),
            '../monitor': { start() {}, '@noCallThru': true },
        })(RED);
        server = app.listen(0, '127.0.0.1', () => {
            port = server.address().port;
            done();
        });
    });

    after(function (done) {
        fs.cpSync(staticBackup, staticRoot, { recursive: true });
        fs.rmSync(staticBackup, { recursive: true, force: true });
        if (!server) {
            return done();
        }
        server.closeAllConnections();
        server.close(done);
    });

    beforeEach(function () {
        authEnabled = false;
        fs.rmSync(testDir, { recursive: true, force: true });
        fs.mkdirSync(testDir, { recursive: true });
        fs.writeFileSync(path.join(testDir, 'a.txt'), 'a');
        outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ur-base-spec-'));
        outsideFile = path.join(outsideDir, 'marker.txt');
        fs.writeFileSync(outsideFile, 'secret');
    });

    afterEach(function () {
        fs.rmSync(testDir, { recursive: true, force: true });
        fs.rmSync(outsideDir, { recursive: true, force: true });
    });

    describe('asset routes', function () {
        for (const route of ['js', 'css', 'jstree']) {
            it(`/ur_base/${route}/* rejects encoded traversal`, async function () {
                const res = await request('GET', `/ur_base/${route}/` + encodeURIComponent(up(outsideFile)));
                res.status.should.be.oneOf(403, 404);
                res.text.should.not.containEql('secret');
            });
        }

        it('still serves a real asset', async function () {
            const asset = path.resolve(__dirname, '../../dist/assets/js/lodash.min.js');
            if (!fs.existsSync(asset)) {
                this.skip();
            }
            const res = await request('GET', '/ur_base/js/lodash.min.js');
            res.status.should.equal(200);
        });
    });

    describe('auth', function () {
        const routes = [
            ['GET', '/uisettings'],
            ['GET', '/ur_base/filebrowser/list/?p=/'],
            ['POST', '/ur_base/filebrowser/new/'],
            ['POST', '/ur_base/filebrowser/copy/'],
            ['POST', '/ur_base/filebrowser/move/'],
            ['POST', '/ur_base/filebrowser/delete/'],
            ['POST', '/ur_base/filebrowser/upload/'],
        ];
        for (const [method, route] of routes) {
            it(`${method} ${route} returns 401 without credentials when adminAuth is on`, async function () {
                authEnabled = true;
                const res = await request(method, route, method === 'POST' ? { body: {} } : {});
                res.status.should.equal(401);
            });
        }

        it('unauthenticated delete does not delete anything', async function () {
            authEnabled = true;
            const res = await request('POST', '/ur_base/filebrowser/delete/', {
                body: { files: [`/${testDirName}/a.txt`] },
            });
            res.status.should.equal(401);
            fs.existsSync(path.join(testDir, 'a.txt')).should.be.true();
        });

        it('unauthenticated upload writes nothing', async function () {
            authEnabled = true;
            const boundary = 'x-boundary';
            const data =
                `--${boundary}\r\nContent-Disposition: form-data; name="p"\r\n\r\n/${testDirName}/\r\n` +
                `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="up.txt"\r\n` +
                `Content-Type: text/plain\r\n\r\nhello\r\n--${boundary}--\r\n`;
            const res = await request('POST', '/ur_base/filebrowser/upload/', {
                raw: true,
                body: { type: `multipart/form-data; boundary=${boundary}`, data },
            });
            res.status.should.equal(401);
            fs.existsSync(path.join(testDir, 'up.txt')).should.be.false();
        });

        it('authenticated requests are allowed', async function () {
            authEnabled = true;
            const res = await request('GET', `/ur_base/filebrowser/list/?p=/${testDirName}`, { auth: true });
            res.status.should.equal(200);
            JSON.parse(res.text).files.map((f) => f.name).should.eql(['a.txt']);
        });
    });

    describe('filebrowser containment', function () {
        it('delete refuses paths outside static root', async function () {
            const res = await request('POST', '/ur_base/filebrowser/delete/', { body: { files: [up(outsideFile)] } });
            res.status.should.equal(200);
            JSON.parse(res.text).should.containEql({ success: 0, errors: 1 });
            fs.existsSync(outsideFile).should.be.true();
        });

        it('delete refuses directories outside static root', async function () {
            const res = await request('POST', '/ur_base/filebrowser/delete/', { body: { files: [up(outsideDir)] } });
            JSON.parse(res.text).errors.should.equal(1);
            fs.existsSync(outsideFile).should.be.true();
        });

        it('delete refuses the static root itself', async function () {
            const res = await request('POST', '/ur_base/filebrowser/delete/', { body: { files: ['/', '.', ''] } });
            JSON.parse(res.text).errors.should.equal(3);
            fs.existsSync(staticRoot).should.be.true();
        });

        it('delete still works inside static root', async function () {
            const res = await request('POST', '/ur_base/filebrowser/delete/', {
                body: { files: [`/${testDirName}/a.txt`] },
            });
            JSON.parse(res.text).success.should.equal(1);
            fs.existsSync(path.join(testDir, 'a.txt')).should.be.false();
        });

        it('copy and move refuse outside source and destination', async function () {
            for (const action of ['copy', 'move']) {
                const res = await request('POST', `/ur_base/filebrowser/${action}/`, {
                    body: {
                        files: [
                            { src: up(outsideFile), dest: `/${testDirName}/stolen.txt` },
                            { src: `/${testDirName}/a.txt`, dest: up(path.join(outsideDir, 'planted.txt')) },
                        ],
                    },
                });
                JSON.parse(res.text).should.containEql({ success: 0, errors: 2 });
            }
            fs.existsSync(path.join(testDir, 'stolen.txt')).should.be.false();
            fs.existsSync(path.join(outsideDir, 'planted.txt')).should.be.false();
            fs.existsSync(path.join(testDir, 'a.txt')).should.be.true();
        });

        it('copy responds even when the last entry is rejected', async function () {
            const res = await request('POST', '/ur_base/filebrowser/copy/', {
                body: {
                    files: [
                        { src: `/${testDirName}/a.txt`, dest: `/${testDirName}/b.txt` },
                        { src: up(outsideFile), dest: `/${testDirName}/c.txt` },
                    ],
                },
            });
            JSON.parse(res.text).should.containEql({ success: 1, errors: 1 });
            fs.existsSync(path.join(testDir, 'b.txt')).should.be.true();
        });

        it('new refuses paths outside static root', async function () {
            const res = await request('POST', '/ur_base/filebrowser/new/', { body: { p: up(path.join(outsideDir, 'x')) } });
            res.status.should.equal(400);
            fs.existsSync(path.join(outsideDir, 'x')).should.be.false();
        });

        it('list does not leave static root', async function () {
            const res = await request('GET', '/ur_base/filebrowser/list/?p=' + encodeURIComponent(up(outsideDir)));
            JSON.parse(res.text).path.should.equal('/');
        });

        it('upload strips directory components from the file name', async function () {
            const boundary = 'x-boundary';
            const data =
                `--${boundary}\r\nContent-Disposition: form-data; name="p"\r\n\r\n/${testDirName}/\r\n` +
                `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${up(
                    path.join(outsideDir, 'planted.txt')
                )}"\r\nContent-Type: text/plain\r\n\r\nhello\r\n--${boundary}--\r\n`;
            await request('POST', '/ur_base/filebrowser/upload/', {
                raw: true,
                body: { type: `multipart/form-data; boundary=${boundary}`, data },
            });
            fs.existsSync(path.join(outsideDir, 'planted.txt')).should.be.false();
            fs.existsSync(path.join(testDir, 'planted.txt')).should.be.true();
        });

        it('upload refuses a destination outside static root', async function () {
            const boundary = 'x-boundary';
            const data =
                `--${boundary}\r\nContent-Disposition: form-data; name="p"\r\n\r\n${up(outsideDir)}\r\n` +
                `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="planted.txt"\r\n` +
                `Content-Type: text/plain\r\n\r\nhello\r\n--${boundary}--\r\n`;
            const res = await request('POST', '/ur_base/filebrowser/upload/', {
                raw: true,
                body: { type: `multipart/form-data; boundary=${boundary}`, data },
            });
            res.status.should.not.equal(200);
            fs.existsSync(path.join(outsideDir, 'planted.txt')).should.be.false();
        });
    });
});
