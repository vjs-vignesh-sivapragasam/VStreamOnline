const Noop = () => null;

module.exports = new Proxy(
  {},
  {
    get(_target, prop) {
      if (prop === '__esModule') return true;
      if (prop === 'default') return Noop;
      return Noop;
    },
  }
);
