const fs = require('fs');
const path = require('path');
const fsPromises = fs.promises;

const auditDir = path.resolve(__dirname, '../../audit');

module.exports = {
    getLog,
    getLogsList,
};

async function getLog(filename) {
    // Only allow plain file names inside the audit folder (no path separators or traversal).
    if (typeof filename !== 'string' || !filename || filename !== path.basename(filename) || filename.startsWith('.')) {
        return undefined;
    }
    try {
        return await fsPromises.readFile(path.join(auditDir, filename), 'utf-8');
    } catch (error) {
        console.log(error);
    }
}

async function getLogsList() {
    try {
        return await fsPromises.readdir(auditDir);
    } catch (error) {
        console.log(error);
    }
}
