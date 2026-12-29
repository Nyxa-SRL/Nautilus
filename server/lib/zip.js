// Archivio ZIP minimo (deflate, niente ZIP64): serve al backup di più società in un solo file.
const zlib = require('node:zlib');

/** @param {{ nome: string, dati: Buffer }[]} voci → Buffer */
function zip(voci) {
  const pezzi = []; const indice = [];
  let pos = 0;
  const ora = new Date();
  const tempo = (ora.getHours() << 11) | (ora.getMinutes() << 5) | (ora.getSeconds() >> 1);
  const giorno = ((ora.getFullYear() - 1980) << 9) | ((ora.getMonth() + 1) << 5) | ora.getDate();
  for (const { nome, dati } of voci) {
    const n = Buffer.from(nome, 'utf8');
    const compresso = zlib.deflateRawSync(dati);
    // Campi comuni all'intestazione locale e all'indice: versione, UTF-8, deflate, data, CRC, dimensioni, nome.
    const comune = Buffer.alloc(26);
    comune.writeUInt16LE(20, 0); comune.writeUInt16LE(0x800, 2); comune.writeUInt16LE(8, 4); comune.writeUInt16LE(tempo, 6); comune.writeUInt16LE(giorno, 8);
    comune.writeUInt32LE(zlib.crc32(dati), 10); comune.writeUInt32LE(compresso.length, 14); comune.writeUInt32LE(dati.length, 18); comune.writeUInt16LE(n.length, 22);
    const locale = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), comune, n, compresso]);
    const coda = Buffer.alloc(14); coda.writeUInt32LE(pos, 10);
    indice.push(Buffer.concat([Buffer.from('PK\x01\x02', 'latin1'), Buffer.from([20, 0]), comune, coda, n]));
    pezzi.push(locale); pos += locale.length;
  }
  const dir = Buffer.concat(indice);
  const fine = Buffer.alloc(22);
  fine.write('PK\x05\x06', 0, 'latin1'); fine.writeUInt16LE(voci.length, 8); fine.writeUInt16LE(voci.length, 10); fine.writeUInt32LE(dir.length, 12); fine.writeUInt32LE(pos, 16);
  return Buffer.concat([...pezzi, dir, fine]);
}

module.exports = { zip };
