// Window scripts only (Node has its own `module`). Shared scripts end with `if (typeof module !== 'undefined') module.exports = …`
// so the desktop side and the tests can require them too.
declare var module: { exports: unknown } | undefined;
