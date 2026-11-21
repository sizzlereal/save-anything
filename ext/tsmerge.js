// Combine a video-only and an audio-only MPEG-TS chunk (both using PID 0x100) into one TS chunk
// with a PMT listing both streams, so mux.js can transmux them into a single MP4.
(function (root) {
  const PMT_PID = 0x1000, V_PID = 0x100, A_PID = 0x101;
  function crc32mpeg(bytes) {
    let crc = 0xFFFFFFFF;
    for (const b of bytes) {
      crc ^= b << 24;
      for (let i = 0; i < 8; i++) crc = (crc & 0x80000000) ? ((crc << 1) ^ 0x04C11DB7) : (crc << 1);
    }
    return crc >>> 0;
  }
  function pmtPacket(programNumber, videoType, audioType) {
    const body = [
      0x02, 0xB0, 0x00,                       // table_id, section_length (patched below)
      programNumber >> 8, programNumber & 255,
      0xC1, 0x00, 0x00,                       // version 0, current, section 0/0
      0xE0 | (V_PID >> 8), V_PID & 255,       // PCR PID = video
      0xF0, 0x00,                             // program_info_length 0
      videoType, 0xE0 | (V_PID >> 8), V_PID & 255, 0xF0, 0x00,
      audioType, 0xE0 | (A_PID >> 8), A_PID & 255, 0xF0, 0x00
    ];
    const len = body.length - 3 + 4;          // bytes after the length field, incl. CRC
    body[1] = 0xB0 | (len >> 8); body[2] = len & 255;
    const crc = crc32mpeg(body);
    body.push(crc >>> 24, (crc >>> 16) & 255, (crc >>> 8) & 255, crc & 255);
    const pkt = new Uint8Array(188).fill(0xFF);
    pkt[0] = 0x47; pkt[1] = 0x40 | (PMT_PID >> 8); pkt[2] = PMT_PID & 255; pkt[3] = 0x10; pkt[4] = 0x00;
    pkt.set(body, 5);
    return pkt;
  }
  const pidOf = (b, o) => ((b[o + 1] & 0x1F) << 8) | b[o + 2];

  // Reads program number and stream types from a chunk's own PMT; falls back to H.264 + AAC.
  function sniff(chunk) {
    const out = { program: 1, type: null };
    for (let o = 0; o + 188 <= chunk.length; o += 188) {
      if (chunk[o] !== 0x47) continue;
      const pid = pidOf(chunk, o);
      if (pid === 0 && chunk[o + 1] & 0x40) { out.program = (chunk[o + 5 + 8] << 8) | chunk[o + 5 + 9] || 1; }
      if (pid === PMT_PID && chunk[o + 1] & 0x40) {
        const s = o + 5, secLen = ((chunk[s + 1] & 0x0F) << 8) | chunk[s + 2];
        const progInfo = ((chunk[s + 10] & 0x0F) << 8) | chunk[s + 11];
        const first = s + 12 + progInfo;
        if (first < s + 3 + secLen - 4) out.type = chunk[first];
        break;
      }
    }
    return out;
  }

  function merge(video, audio) {
    const v = sniff(video), a = sniff(audio);
    const parts = [];
    let pat = null;
    for (let o = 0; o + 188 <= video.length; o += 188) {
      if (video[o] === 0x47 && pidOf(video, o) === 0) { pat = video.subarray(o, o + 188); break; }
    }
    if (pat) parts.push(pat);
    parts.push(pmtPacket(v.program, v.type || 0x1B, a.type || 0x0F));
    const push = (src, rewrite) => {
      for (let o = 0; o + 188 <= src.length; o += 188) {
        if (src[o] !== 0x47) continue;
        const pid = pidOf(src, o);
        if (pid === 0 || pid === PMT_PID) continue;
        const pkt = src.slice(o, o + 188);
        if (rewrite && pid === V_PID) { pkt[1] = (pkt[1] & 0xE0) | (A_PID >> 8); pkt[2] = A_PID & 255; }
        parts.push(pkt);
      }
    };
    push(video, false);
    push(audio, true);
    const out = new Uint8Array(parts.length * 188);
    parts.forEach((p, i) => out.set(p, i * 188));
    return out;
  }
  root.SaveAnythingTs = { merge };
  if (typeof module !== 'undefined') module.exports = root.SaveAnythingTs;
})(typeof window !== 'undefined' ? window : globalThis);
