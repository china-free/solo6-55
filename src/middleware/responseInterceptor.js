const { PassThrough } = require('stream');

function responseInterceptor(callback) {
  return function(req, res, next) {
    const originalWrite = res.write;
    const originalEnd = res.end;
    const chunks = [];

    const passThrough = new PassThrough();

    res.write = function(chunk, encoding, cb) {
      if (typeof encoding === 'function') {
        cb = encoding;
        encoding = null;
      }

      if (chunk !== null && chunk !== undefined) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
        passThrough.write(chunk, encoding);
      }

      return originalWrite.call(res, chunk, encoding, cb);
    };

    res.end = function(chunk, encoding, cb) {
      if (typeof chunk === 'function') {
        cb = chunk;
        chunk = null;
        encoding = null;
      } else if (typeof encoding === 'function') {
        cb = encoding;
        encoding = null;
      }

      if (chunk !== null && chunk !== undefined) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
        passThrough.end(chunk, encoding);
      } else {
        passThrough.end();
      }

      const body = Buffer.concat(chunks);
      const contentType = res.getHeader('content-type') || '';

      let parsedBody = body;
      if (contentType.includes('application/json')) {
        try {
          parsedBody = JSON.parse(body.toString('utf8'));
        } catch (e) {
          parsedBody = body.toString('utf8');
        }
      } else if (contentType.includes('text/')) {
        parsedBody = body.toString('utf8');
      }

      const responseData = {
        statusCode: res.statusCode,
        headers: res.getHeaders(),
        body: parsedBody,
        rawBody: body
      };

      callback(req, res, responseData);

      return originalEnd.call(res, chunk, encoding, cb);
    };

    next();
  };
}

module.exports = responseInterceptor;
