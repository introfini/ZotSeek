/**
 * Stored embeddings to the unit vectors search reads, so that similarity is a
 * dot product.
 *
 * One decoder serves one load of the index. Vectors are packed into shared
 * blocks because a large library has over 100,000 of them.
 */

const VECTORS_PER_BLOCK = 256;

const EMPTY = new Float32Array(0);

export class VectorDecoder {
  private block = EMPTY;
  private used = 0;

  /** `native` is Uint8Array.setFromBase64, which Zotero 8 has and Node 22 lacks. */
  constructor(private native = typeof (Uint8Array.prototype as any).setFromBase64 === 'function') {}

  /** L2-normalized; input that cannot be read gives an empty vector. */
  decode(stored: string | null): Float32Array {
    if (!stored) return EMPTY;
    let vector: Float32Array | null;
    try {
      // Rows from schema v4 and earlier hold a JSON array instead of base64.
      vector = stored.startsWith('[') ? this.fromJSON(stored) : this.fromBase64(stored);
    } catch {
      return EMPTY;
    }
    if (!vector) return EMPTY;

    let norm = 0;
    for (let i = 0; i < vector.length; i++) norm += vector[i] * vector[i];
    norm = Math.sqrt(norm);
    if (norm > 0) {
      for (let i = 0; i < vector.length; i++) vector[i] /= norm;
    }
    return vector;
  }

  private fromJSON(stored: string): Float32Array | null {
    const values = JSON.parse(stored);
    if (!Array.isArray(values)) return null;
    const vector = this.take(values.length);
    vector.set(values);
    return vector;
  }

  private fromBase64(stored: string): Float32Array | null {
    if (this.native) {
      const padding = stored.endsWith('==') ? 2 : stored.endsWith('=') ? 1 : 0;
      const size = Math.floor((stored.length - padding) * 3 / 4);
      if (size % 4 !== 0) return null;
      const vector = this.take(size / 4);
      const bytes = new Uint8Array(vector.buffer, vector.byteOffset, size) as any;
      return bytes.setFromBase64(stored).written === size ? vector : null;
    }

    const binary = atob(stored);
    if (binary.length % 4 !== 0) return null;
    const vector = this.take(binary.length / 4);
    const bytes = new Uint8Array(vector.buffer, vector.byteOffset, binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return vector;
  }

  private take(length: number): Float32Array {
    if (this.used + length > this.block.length) {
      this.block = new Float32Array(length * VECTORS_PER_BLOCK);
      this.used = 0;
    }
    const vector = this.block.subarray(this.used, this.used + length);
    this.used += length;
    return vector;
  }
}
