module.exports = function (RED) {
    var ui = require('../ui')(RED);
    var path = require('path');
    var fs = require('fs');
    var multer = require('multer');
    var node;
    var set = RED.settings.ui || { path: '/ui' };
    let monitor = require('../monitor');

    function BaseNode(config) {
        RED.nodes.createNode(this, config);
        node = this;

        if (monitor) {
            monitor.start(config.site);
        }

        // var baseFontName =
        //     '-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Oxygen-Sans,Ubuntu,Cantarell,Helvetica Neue,sans-serif';

        // var defaultLightTheme = {
        //     baseColor: '#0094CE',
        //     baseFont: baseFontName,
        // };
        // var defaultDarkTheme = {
        //     baseColor: '#097479',
        //     baseFont: baseFontName,
        // };
        // var defaultCustomTheme = {
        //     name: 'Untitled Theme 1',
        //     baseColor: defaultLightTheme.baseColor,
        //     baseFont: baseFontName,
        // };
        // var defaultAngularTheme = {
        //     primary: 'indigo',
        //     accents: 'teal',
        //     warn: 'red',
        //     background: 'grey',
        // };

        // Setup theme name
        // First try old format (for upgrading with old flow file)
        // Then try new format
        // Else fallback to theme-light
        // var themeName;
        // if (typeof config.theme === 'string') {
        //     themeName = config.theme;
        // } else {
        //     themeName = config.theme.name || 'theme-light';
        // }

        // Setup other styles
        // var defaultThemeState = {};
        // if (themeName === 'theme-light') {
        //     defaultThemeState['base-font'] = { value: baseFontName };
        //     defaultThemeState['base-color'] = { value: '#0094CE' };
        //     defaultThemeState['page-backgroundColor'] = { value: '#fafafa' };
        //     defaultThemeState['page-titlebar-backgroundColor'] = {
        //         value: '#0094CE',
        //     };
        //     defaultThemeState['page-sidebar-backgroundColor'] = {
        //         value: '#ffffff',
        //     };
        //     defaultThemeState['group-backgroundColor'] = { value: '#ffffff' };
        //     defaultThemeState['group-textColor'] = { value: '#000000' };
        //     defaultThemeState['group-borderColor'] = { value: '#ffffff' };
        //     defaultThemeState['widget-textColor'] = { value: '#111111' };
        //     defaultThemeState['widget-backgroundColor'] = { value: '#0094CE' };
        // } else {
        //     defaultThemeState['base-font'] = { value: baseFontName };
        //     defaultThemeState['base-color'] = { value: '#097479' };
        //     defaultThemeState['page-backgroundColor'] = { value: '#111111' };
        //     defaultThemeState['page-titlebar-backgroundColor'] = {
        //         value: '#097479',
        //     };
        //     defaultThemeState['page-sidebar-backgroundColor'] = {
        //         value: '#000000',
        //     };
        //     defaultThemeState['group-backgroundColor'] = { value: '#333333' };
        //     defaultThemeState['group-textColor'] = { value: '#10cfd8' };
        //     defaultThemeState['group-borderColor'] = { value: '#555555' };
        //     defaultThemeState['widget-textColor'] = { value: '#eeeeee' };
        //     defaultThemeState['widget-backgroundColor'] = { value: '#097479' };
        // }

        // var defaultThemeObject = {
        //     name: themeName,
        //     lightTheme: config.theme.lightTheme || defaultLightTheme,
        //     darkTheme: config.theme.darkTheme || defaultDarkTheme,
        //     customTheme: config.theme.customTheme || defaultCustomTheme,
        //     angularTheme: config.theme.angularTheme || defaultAngularTheme,
        //     themeState: config.theme.themeState || defaultThemeState,
        // };

        this.config = {
            // theme: defaultThemeObject,
            site: config.site,
        };
        ui.addBaseConfig(this.config);
    }
    RED.nodes.registerType('ur_base', BaseNode);

    RED.library.register('themes');

    /**
     * Resolve `rel` against `root` and return the absolute path, or null if the
     * result would fall outside `root`. Leading slashes in `rel` are treated as
     * relative to `root` (the editor sends paths like "/folder/file").
     */
    function resolveInside(root, rel) {
        if (rel === undefined || rel === null) {
            rel = '';
        }
        if (typeof rel !== 'string' || rel.indexOf('\0') !== -1) {
            return null;
        }
        const base = path.resolve(root);
        const resolved = path.resolve(base, '.' + path.sep + rel);
        if (resolved === base || resolved.startsWith(base + path.sep)) {
            return resolved;
        }
        return null;
    }

    const canRead = RED.auth.needsPermission('ur_base.read');
    const canWrite = RED.auth.needsPermission('ur_base.write');

    RED.httpAdmin.get('/uisettings', canRead, function (req, res) {
        res.json(set);
    });

    // Static editor assets. These are loaded via <script>/<link> tags, which do not carry the
    // editor's bearer token, so they cannot require auth; containment is enforced instead.
    function serveAssets(route, dir) {
        const assetRoot = path.join(__dirname, dir);
        RED.httpAdmin.get(route, function (req, res) {
            const rel = req.params[0];
            if (!resolveInside(assetRoot, rel)) {
                res.sendStatus(403);
                return;
            }
            res.sendFile(rel, { root: assetRoot, dotfiles: 'deny' }, function (err) {
                if (err) {
                    if (!res.headersSent) {
                        res.sendStatus(err.status || 404);
                    }
                    if (node) {
                        node.warn(path.join(dir, rel) + ' not found. Maybe running in dev mode.');
                    } else {
                        console.log('ur_base - error:', err.message);
                    }
                }
            });
        });
    }
    serveAssets('/ur_base/js/*', '../dist/assets/js');
    serveAssets('/ur_base/css/*', '../dist/assets/css');
    serveAssets('/ur_base/jstree/*', '../dist/assets/jstree');

    let staticRoot = path.resolve(__dirname, '../static');

    const storage = multer.diskStorage({
        destination: function (req, file, callback) {
            let absPath = resolveInside(staticRoot, req.body.p);
            if (!absPath) {
                callback(new Error('Illegal path'));
                return;
            }
            callback(null, absPath);
        },
        filename: function (req, file, callback) {
            let name = path.basename(String(file.originalname || ''));
            if (!name || name === '.' || name === '..') {
                callback(new Error('Illegal file name'));
                return;
            }
            callback(null, name);
        },
    });
    const upload = multer({ storage: storage });

    function traverseDir(dir, recursive, filter) {
        let files = [];
        if (fs.existsSync(dir)) {
            fs.readdirSync(dir).forEach(file => {
                if (file.indexOf('.') !== 0) {
                    let fullPath = path.join(dir, file);
                    let stat = fs.lstatSync(fullPath);
                    if (stat.isDirectory()) {
                        let d = { name: file, type: 'd', mtime: stat.mtime.toISOString(), size: stat.size };
                        if (recursive) {
                            d.files = traverseDir(fullPath, recursive, filter);
                            if (filter && !d.files.length) {
                                return; // recursive filter traverse found no files in this folder.
                            }
                        }
                        files.push(d);
                    } else {
                        if (!filter || new RegExp('\.(' + filter.replace(/\W+/g, '|') + ')$', 'i').test(file)) {
                            files.push({ name: file, type: 'f', mtime: stat.mtime.toISOString(), size: stat.size });
                        }
                    }
                }
            });
        }
        return files;
    }

    function copyFolderSync(src, dest) {
        if (!fs.existsSync(dest)) {
            fs.mkdirSync(dest);
        }
        fs.readdirSync(src).forEach(file => {
            let srcPath = path.join(src, file);
            let destPath = path.join(dest, file);
            if (fs.lstatSync(srcPath).isFile()) {
                fs.copyFileSync(srcPath, destPath);
            } else {
                copyFolderSync(srcPath, destPath);
            }
        });
    }

    function toArray(value) {
        if (value === undefined || value === null) {
            return [];
        }
        return Array.isArray(value) ? value : [value];
    }

    /** Resolve a path inside staticRoot that is not staticRoot itself. */
    function resolveEntry(rel) {
        let p = resolveInside(staticRoot, rel);
        return p && p !== staticRoot ? p : null;
    }

    RED.httpAdmin.get('/ur_base/filebrowser/list/', canRead, function (req, res) {
        try {
            let filter = typeof req.query.f === 'string' ? req.query.f : '';
            let recursive = !!req.query.r;
            let absPath = resolveInside(staticRoot, req.query.p) || staticRoot; // do not navigate away from static root
            if (fs.existsSync(absPath)) {
                let files = traverseDir(absPath, recursive, filter);
                res.json({
                    path: absPath.substr(staticRoot.length).split(path.sep).join('/') || '/',
                    files: files
                });
            } else {
                res.send('file/folder path does not exist');
            }
        }
        catch (e) {
            console.error(e);
            res.status(500).send(e.message);
        }
    });

    RED.httpAdmin.post('/ur_base/filebrowser/new/', canWrite, function (req, res) {
        let absPath = resolveEntry(req.body.p);
        if (!absPath) {
            res.status(400).send('Illegal path');
            return;
        }
        fs.mkdir(absPath, function(err) {
            if (err) {
                res.status(500).send(err.message);
                return;
            }
            res.send("ok");
        })
    });

    function transferFiles(req, res, transfer) {
        let results = { errors: 0, success: 0 };
        for (let file of toArray(req.body.files)) {
            let key = file && typeof file.src === 'string' ? file.src : String(file && file.src);
            let src = file && resolveEntry(file.src);
            if (!src) {
                results[key] = 'Illegal source path';
                results.errors += 1;
                continue;
            }
            let dest = resolveEntry(file.dest);
            if (!dest) {
                results[key] = 'Illegal destination path';
                results.errors += 1;
                continue;
            }
            try {
                transfer(src, dest);
                results[key] = true;
                results.success += 1;
            } catch (err) {
                results[key] = err.message;
                results.errors += 1;
            }
        }
        res.json(results);
    }

    RED.httpAdmin.post('/ur_base/filebrowser/copy/', canWrite, function (req, res) {
        transferFiles(req, res, function (src, dest) {
            if (fs.lstatSync(src).isDirectory()) {
                if (dest.startsWith(src + path.sep)) {
                    throw new Error('Cannot copy a folder into itself');
                }
                copyFolderSync(src, dest);
            } else {
                fs.copyFileSync(src, dest);
            }
        });
    });

    RED.httpAdmin.post('/ur_base/filebrowser/move/', canWrite, function (req, res) {
        transferFiles(req, res, function (src, dest) {
            fs.renameSync(src, dest);
        });
    });

    RED.httpAdmin.post('/ur_base/filebrowser/delete/', canWrite, function (req, res) {
        let results = { errors: 0, success: 0 };
        for (let file of toArray(req.body.files)) {
            let key = String(file);
            let filepath = resolveEntry(file);
            if (!filepath) {
                results[key] = 'Illegal path';
                results.errors += 1;
                continue;
            }
            try {
                if (fs.existsSync(filepath)) {
                    fs.rmSync(filepath, { recursive: true });
                    results[key] = true;
                    results.success += 1;
                }
            } catch (err) {
                results[key] = err.message;
                results.errors += 1;
            }
        }
        res.json(results);
    });

    // canWrite must run before multer so unauthenticated uploads are never written to disk.
    RED.httpAdmin.post('/ur_base/filebrowser/upload/', canWrite, upload.array('files'), function (req, res, next) {
        res.send("ok");
    });
};
