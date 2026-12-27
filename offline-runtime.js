(function () {
  'use strict';

  const nativeFetch = window.fetch;
  const telemetryUrl = /^https:\/\/odml\.pa\.googleapis\.com\/v1\/log(?:$|\?)/;

  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input && input.url;
    if (typeof url === 'string' && telemetryUrl.test(url)) {
      return Promise.resolve({
        ok: true,
        status: 204,
        text: () => Promise.resolve(''),
      });
    }
    return nativeFetch.call(this, input, init);
  };
})();
