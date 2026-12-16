#![no_std]
/** File: sample_garment_color.rs | Purpose: Find the dominant fabric shade in a 32x32 RGBA thumbnail | Layer: Compute | Domain: Offline styling | Deps: core */
use core::panic::PanicInfo;

#[panic_handler]
fn panic(_: &PanicInfo) -> ! { core::arch::wasm32::unreachable() }

static mut PIXELS: [u8; 4096] = [0; 4096];

#[no_mangle]
pub extern "C" fn buffer() -> *mut u8 { core::ptr::addr_of_mut!(PIXELS).cast() }

// Browser writes a complete thumbnail before each synchronous invocation.
// Weight the middle higher to limit background influence on product photos.
#[no_mangle]
pub extern "C" fn dominant() -> i32 {
    let mut bins = [[0u32; 4]; 512];
    let mut best = 0;
    for i in 0..1024 {
        let p = unsafe { buffer().add(i * 4) };
        let [r, g, b, a] = unsafe { p.cast::<[u8; 4]>().read() };
        if a < 128 { continue; }
        let k = ((r as usize >> 5) << 6) | ((g as usize >> 5) << 3) | (b as usize >> 5);
        let center = (7..25).contains(&(i % 32)) && (5..27).contains(&(i / 32));
        let w = if r.min(g).min(b) > 242 { 1 } else if center { 12 } else { 2 };
        bins[k][0] += w;
        bins[k][1] += r as u32 * w;
        bins[k][2] += g as u32 * w;
        bins[k][3] += b as u32 * w;
        if bins[k][0] > bins[best][0] { best = k; }
    }
    let [total, r, g, b] = bins[best];
    if total == 0 { return -1; }
    (((r / total) << 16) | ((g / total) << 8) | (b / total)) as i32
}
