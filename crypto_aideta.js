/* crypto_aideta.js
   AES-GCM + PBKDF2 helpers for .AIdeta export/import

   Exports:
     - AICrypto.encryptBundle(bundleObj, password) -> Promise<string> (JSON string)
     - AICrypto.decryptBundle(textOrJson, password) -> Promise<object> (decoded bundle)
     - AICrypto.isAIdeta(textOrObj) -> boolean
     - AICrypto.bufToB64 / b64ToBuf helpers (optional)
*/
(function(){
  'use strict';

  // --- helpers ---
  function bufToB64(buf){
    // buf: ArrayBuffer or TypedArray.buffer
    const bytes = new Uint8Array(buf instanceof ArrayBuffer ? buf : buf.buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function b64ToBuf(b64){
    const binary = atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  function randomBytes(len){
    const a = new Uint8Array(len);
    crypto.getRandomValues(a);
    return a;
  }

  async function deriveKey(password, saltUint8){
    // password: string
    // saltUint8: Uint8Array
    const enc = new TextEncoder();
    const pwKey = await crypto.subtle.importKey(
      'raw',
      enc.encode(String(password || '')),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    const key = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltUint8,
        iterations: 200000,
        hash: 'SHA-256'
      },
      pwKey,
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt']
    );
    return key;
  }

  // --- main functions ---
  async function encryptBundle(bundleObj, password){
    // bundleObj: any JSON-serializable value
    // password: string (can be empty)
    const json = JSON.stringify(bundleObj);
    const enc = new TextEncoder();
    const plain = enc.encode(json);

    const salt = randomBytes(16); // 128-bit salt
    const iv = randomBytes(12);   // 96-bit iv recommended for AES-GCM

    const key = await deriveKey(password || '', salt);
    const cipherBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv },
      key,
      plain
    );

    const out = {
      v: 1,
      salt: bufToB64(salt.buffer),
      iv: bufToB64(iv.buffer),
      data: bufToB64(cipherBuf)
    };
    return JSON.stringify(out, null, 2);
  }

  async function decryptBundle(textOrJson, password){
    // If input is raw JSON object (already parsed), handle accordingly.
    let obj = textOrJson;
    if (typeof textOrJson === 'string') {
      try { obj = JSON.parse(textOrJson); }
      catch(e) { throw new Error('Invalid JSON input'); }
    }

    // If object appears encrypted (contains data + salt + iv) -> decrypt
    if (obj && typeof obj === 'object' && obj.data && obj.salt && obj.iv) {
      try {
        const saltBuf = b64ToBuf(obj.salt);
        const ivBuf = b64ToBuf(obj.iv);
        const dataBuf = b64ToBuf(obj.data);

        const key = await deriveKey(password || '', new Uint8Array(saltBuf));
        const plainBuf = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: new Uint8Array(ivBuf) },
          key,
          dataBuf
        );
        const dec = new TextDecoder().decode(plainBuf);
        return JSON.parse(dec);
      } catch (e) {
        // Re-throw with friendly message
        throw new Error('Decrypt failed: ' + (e && e.message ? e.message : String(e)));
      }
    }

    // If not encrypted, assume it's already a plain export object
    if (obj && typeof obj === 'object') return obj;

    throw new Error('Unsupported AIdeta format');
  }

  function isAIdeta(input){
    // Accept string or object
    let obj = input;
    if (typeof input === 'string'){
      try{ obj = JSON.parse(input); } catch(e){ return false; }
    }
    return !!(obj && typeof obj === 'object' && obj.data && obj.salt && obj.iv);
  }

  // Optional convenience: create downloadable blob (app may have its own)
  function makeBlobForEncryptedText(encryptedJsonString){
    return new Blob([encryptedJsonString], { type: 'application/json' });
  }

  // Export
  window.AICrypto = Object.assign(window.AICrypto || {}, {
    encryptBundle,
    decryptBundle,
    isAIdeta,
    bufToB64,
    b64ToBuf,
    makeBlobForEncryptedText
  });

})();