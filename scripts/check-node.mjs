const [major, minor] = process.versions.node.split('.').map(Number);
const supported = (major === 24 || major === 26) && minor >= 14;

if (!supported) {
  console.error('Detected Node.js ' + process.version + '.');
  console.error('Unfiltered requires Node.js 26.14.0 or newer in the 26.x series, or 24.14.0 or newer in the 24.x series.');
  process.exitCode = 1;
}
