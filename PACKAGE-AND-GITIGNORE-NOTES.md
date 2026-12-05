# Package and Git ignore configuration

The repository root is the deployable storefront/API project. Its `package.json` starts `backend/server.js`, so its dependencies now match the backend's actual runtime stack: Express 5, Mongoose 9, Redis 4, and dotenv 18. The previous root manifest contained unrelated dependencies and mismatched major versions (including an accidental `moongose` dependency).

The root lockfile was aligned to the backend lockfile's resolved dependency graph. The separate `mm-luxe-admin/` application keeps its own package manifest and lockfile because it is independently served and tested.

The root `.gitignore` excludes dependencies, secrets, build/test output, editor files, logs, and runtime uploads. It does not ignore source files, frontend assets, or the Admin application.
