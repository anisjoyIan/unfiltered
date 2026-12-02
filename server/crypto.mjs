import {
  createCipheriv, createDecipheriv, hkdfSync, randomBytes, scryptSync
} from 'node:crypto';

export function seal(key, value, context) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString('base64');
}

export function open(key, value, context) {
  if (typeof value !== 'string') throw new Error('Invalid encrypted data');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length < 29 || bytes.toString('base64') !== value) throw new Error('Invalid ciphertext');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(bytes.subarray(12, 28));
  const plain = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
  try {
    return JSON.parse(plain.toString('utf8'));
  } finally {
    plain.fill(0);
  }
}

export function newRecoveryKey() {
  return randomBytes(32).toString('hex').match(/.{8}/g).join('-').toUpperCase();
}

function derive(secret, salt, kind) {
  if (kind === 'password') {
    if (typeof secret !== 'string' || secret.length > 256) throw new Error('Invalid password');
    return scryptSync(secret, salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 160 * 1024 * 1024 });
  }
  if (typeof secret !== 'string' || secret.length > 100) throw new Error('Invalid recovery key');
  const hex = secret.replace(/[\s-]/g, '');
  if (!/^[a-f0-9]{64}$/i.test(hex)) throw new Error('Invalid recovery key');
  const raw = Buffer.from(hex, 'hex');
  try {
    return Buffer.from(hkdfSync('sha256', raw, salt, 'unfiltered/v1/recovery', 32));
  } finally {
    raw.fill(0);
  }
}

export function wrap(key, secret, kind) {
  const salt = randomBytes(16);
  const wrappingKey = derive(secret, salt, kind);
  try {
    return { salt: salt.toString('hex'), ciphertext: seal(wrappingKey, key.toString('hex'), 'wrapper:' + kind) };
  } finally {
    wrappingKey.fill(0);
  }
}

export function validWrapper(wrapper) {
  return wrapper && typeof wrapper.salt === 'string' && /^[a-f0-9]{32}$/.test(wrapper.salt)
    && typeof wrapper.ciphertext === 'string' && /^[A-Za-z0-9+/]{126}==$/.test(wrapper.ciphertext);
}

export function unwrap(wrapper, secret, kind) {
  if (!validWrapper(wrapper)) throw new Error('Invalid wrapper');
  const wrappingKey = derive(secret, Buffer.from(wrapper.salt, 'hex'), kind);
  try {
    const hex = open(wrappingKey, wrapper.ciphertext, 'wrapper:' + kind);
    if (typeof hex !== 'string' || !/^[a-f0-9]{64}$/.test(hex)) throw new Error('Invalid vault key');
    return Buffer.from(hex, 'hex');
  } finally {
    wrappingKey.fill(0);
  }
}
