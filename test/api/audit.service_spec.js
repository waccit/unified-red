const should = require('should');
const auditService = require('../../api/audit/audit.service');

describe('auditService', function () {
    describe('#getLog()', function () {
        for (const name of ['../package.json', '../../package.json', '..%2fpackage.json', '/etc/hosts', '.', '..', '']) {
            it(`refuses ${JSON.stringify(name)}`, async function () {
                should(await auditService.getLog(name)).be.undefined();
            });
        }
    });
});
