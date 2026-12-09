/// Injectable randomness (runner and plan shuffle use it, tests use a seed).
pub trait Rng {
    /// Uniform in `0..n` (n > 0).
    fn below(&mut self, n: usize) -> usize;
    /// Uniform in 0.0..=1.0 (4 decimals).
    fn unit(&mut self) -> f64 {
        self.below(10_001) as f64 / 10_000.0
    }
}

/// SplitMix64: tiny, deterministic, good enough for shuffling.
pub struct SplitMix(pub u64);

impl Rng for SplitMix {
    fn below(&mut self, n: usize) -> usize {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        ((z ^ (z >> 31)) % n as u64) as usize
    }
}

/// Fisher–Yates, same walk as wb.js buildPlan.
pub fn shuffle<T>(v: &mut [T], rng: &mut impl Rng) {
    for i in (1..v.len()).rev() {
        v.swap(i, rng.below(i + 1));
    }
}
