use ab_glyph::{point, Font, FontRef, ScaleFont};
use anyhow::{ensure, Result};
use image::{Pixel, Rgba, RgbaImage};
use serde::Deserialize;
use std::collections::HashMap;
use std::path::PathBuf;

pub static FONT: &[u8] = include_bytes!("../../../resources/fonts/NotoSansSC.ttf");

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Layer {
    pub id: String,
    pub asset_id: Option<String>,
    pub role: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub rotation: f32,
    pub text: Option<String>,
    pub font_size: Option<f32>,
    pub color: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Template {
    pub layers: Vec<Layer>,
    pub format: String,
    pub size: u32,
    #[serde(default)]
    pub jpg_size: Option<u32>,
    pub mode: String,
}

pub fn validate(t: &Template) -> Result<()> {
    ensure!(
        t.layers.len() <= 100 && ["main", "gift", "text"].contains(&t.mode.as_str()),
        "模板结构无效"
    );
    ensure!(
        t.layers.iter().filter(|l| l.role == "main").count() == 1,
        "需要一个主产品"
    );
    let mut ids = std::collections::HashSet::new();
    for l in &t.layers {
        ensure!(!l.id.is_empty(), "图层 ID 不能为空");
        ensure!(ids.insert(&l.id), "图层 ID 重复");
        ensure!(
            [l.x, l.y, l.width, l.height, l.rotation]
                .iter()
                .all(|v| v.is_finite() && v.abs() <= 10000.),
            "图层坐标无效"
        );
        ensure!(
            l.width > 0. && l.height > 0. && ["main", "gift", "text"].contains(&l.role.as_str()),
            "图层无效"
        );
        if l.role == "text" {
            ensure!(
                l.text.as_ref().is_some_and(|s| s.chars().count() <= 300),
                "文字无效"
            );
            ensure!(
                l.font_size
                    .is_some_and(|s| s.is_finite() && (8. ..=500.).contains(&s)),
                "字号无效"
            );
        } else {
            ensure!(
                l.asset_id.as_deref().is_some_and(|id| !id.is_empty()),
                "缺少素材"
            )
        }
    }
    if let Some(jpg_size) = t.jpg_size {
        ensure!((100..=2000).contains(&jpg_size), "输出设置无效");
    }
    ensure!(
        (t.format == "jpg" && t.size >= 100 && t.size <= 600)
            || (t.format == "png" && (100..=600).contains(&t.size)),
        "输出设置无效"
    );
    Ok(())
}

// Remove near-white pixels connected to the outside of a JPEG. Originals remain untouched.
pub fn load_image(path: &PathBuf) -> Result<RgbaImage> {
    let mut im = image::open(path)?.into_rgba8();
    if !matches!(
        path.extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase()
            .as_str(),
        "jpg" | "jpeg"
    ) {
        return Ok(im);
    }
    let (w, h) = im.dimensions();
    let mut seen = vec![false; (w as usize) * (h as usize)];
    let mut stack = Vec::new();
    let test =
        |x: u32, y: u32, im: &RgbaImage, seen: &mut Vec<bool>, stack: &mut Vec<(u32, u32)>| {
            let i = (y * w + x) as usize;
            if !seen[i] {
                seen[i] = true;
                let p = im.get_pixel(x, y);
                if p.0[..3].iter().all(|v| *v >= 238) {
                    stack.push((x, y))
                }
            }
        };
    for x in 0..w {
        test(x, 0, &im, &mut seen, &mut stack);
        test(x, h - 1, &im, &mut seen, &mut stack)
    }
    for y in 0..h {
        test(0, y, &im, &mut seen, &mut stack);
        test(w - 1, y, &im, &mut seen, &mut stack)
    }
    while let Some((x, y)) = stack.pop() {
        im.get_pixel_mut(x, y).0[3] = 0;
        if x > 0 {
            test(x - 1, y, &im, &mut seen, &mut stack)
        }
        if x + 1 < w {
            test(x + 1, y, &im, &mut seen, &mut stack)
        }
        if y > 0 {
            test(x, y - 1, &im, &mut seen, &mut stack)
        }
        if y + 1 < h {
            test(x, y + 1, &im, &mut seen, &mut stack)
        }
    }
    Ok(im)
}
fn text_image(l: &Layer, scale: f32) -> Result<RgbaImage> {
    let font = FontRef::try_from_slice(FONT).map_err(|e| anyhow::anyhow!("{e}"))?;
    let fs = l.font_size.unwrap_or(40.) * scale;
    let font = font.as_scaled(fs);
    let text = l.text.as_deref().unwrap_or("");
    let mut glyph_ids = Vec::new();
    let mut positions = Vec::new();
    let mut x = 0.;
    let mut prev = None;
    for c in text.chars() {
        let gid = font.glyph_id(c);
        if let Some(p) = prev {
            x += font.kern(p, gid)
        }
        glyph_ids.push(gid);
        positions.push(x);
        x += font.h_advance(gid);
        prev = Some(gid);
    }
    let text_w = x.max(0.);
    // The layer box defines the text width; text is centered horizontally inside it.
    let w = (l.width * scale).round().clamp(1., 8192.) as u32;
    let h = (font.height().ceil() as u32 + 4).clamp(1, 2048);
    let offset_x = (w as f32 - text_w) / 2.;
    let mut out = RgbaImage::new(w, h);
    let color = l
        .color
        .as_deref()
        .unwrap_or("#222222")
        .trim_start_matches('#');
    let rgb = if color.len() == 6 {
        u32::from_str_radix(color, 16).unwrap_or(0x222222)
    } else {
        0x222222
    };
    for (gid, pos) in glyph_ids.into_iter().zip(positions) {
        let glyph = gid.with_scale_and_position(fs, point(pos + offset_x, font.ascent()));
        if let Some(outline) = font.outline_glyph(glyph) {
            let b = outline.px_bounds();
            outline.draw(|gx, gy, c| {
                let px = gx as i32 + b.min.x as i32;
                let py = gy as i32 + b.min.y as i32;
                if px >= 0 && py >= 0 && px < w as i32 && py < h as i32 {
                    let p = Rgba([
                        (rgb >> 16) as u8,
                        (rgb >> 8) as u8,
                        rgb as u8,
                        (c * 255.) as u8,
                    ]);
                    out.get_pixel_mut(px as u32, py as u32).blend(&p);
                }
            });
        }
    }
    Ok(out)
}
fn sample(im: &RgbaImage, x: f32, y: f32) -> Rgba<u8> {
    let (w, h) = im.dimensions();
    let x = x.clamp(0., (w - 1) as f32);
    let y = y.clamp(0., (h - 1) as f32);
    let x0 = x.floor() as u32;
    let y0 = y.floor() as u32;
    let dx = x - x0 as f32;
    let dy = y - y0 as f32;
    let mut c = [0f32; 4];
    for (xx, yy, k) in [
        (x0, y0, (1. - dx) * (1. - dy)),
        ((x0 + 1).min(w - 1), y0, dx * (1. - dy)),
        (x0, (y0 + 1).min(h - 1), (1. - dx) * dy),
        ((x0 + 1).min(w - 1), (y0 + 1).min(h - 1), dx * dy),
    ] {
        let p = im.get_pixel(xx, yy).0;
        let a = p[3] as f32 / 255.;
        for i in 0..3 {
            c[i] += p[i] as f32 * a * k
        }
        c[3] += a * k;
    }
    if c[3] > 0. {
        Rgba([
            (c[0] / c[3]) as u8,
            (c[1] / c[3]) as u8,
            (c[2] / c[3]) as u8,
            (c[3] * 255.) as u8,
        ])
    } else {
        Rgba([0, 0, 0, 0])
    }
}
pub fn render(
    t: &Template,
    paths: &HashMap<String, PathBuf>,
    size: u32,
    white: bool,
) -> Result<RgbaImage> {
    validate(t)?;
    let scale = size as f32 / 800.;
    let mut out = RgbaImage::from_pixel(
        size,
        size,
        if white {
            Rgba([255, 255, 255, 255])
        } else {
            Rgba([0, 0, 0, 0])
        },
    );
    for l in &t.layers {
        let (im, w, h) = if l.role == "text" {
            let im = text_image(l, scale)?;
            let (w, h) = im.dimensions();
            (im, w as f32, h as f32)
        } else {
            let path = paths
                .get(l.asset_id.as_ref().unwrap())
                .ok_or_else(|| anyhow::anyhow!("素材不存在"))?;
            (load_image(path)?, l.width * scale, l.height * scale)
        };
        let ox = l.x * scale;
        let oy = l.y * scale;
        let (sn, cs) = l.rotation.to_radians().sin_cos();
        // Limit work to the rotated rectangle's bounding box.
        let xs = [ox, ox + cs * w, ox - sn * h, ox + cs * w - sn * h];
        let ys = [oy, oy + sn * w, oy + cs * h, oy + sn * w + cs * h];
        let x0 = xs
            .iter()
            .copied()
            .fold(f32::INFINITY, f32::min)
            .floor()
            .clamp(0., size as f32) as u32;
        let x1 = xs
            .iter()
            .copied()
            .fold(f32::NEG_INFINITY, f32::max)
            .ceil()
            .clamp(0., size as f32) as u32;
        let y0 = ys
            .iter()
            .copied()
            .fold(f32::INFINITY, f32::min)
            .floor()
            .clamp(0., size as f32) as u32;
        let y1 = ys
            .iter()
            .copied()
            .fold(f32::NEG_INFINITY, f32::max)
            .ceil()
            .clamp(0., size as f32) as u32;
        for y in y0..y1 {
            for x in x0..x1 {
                let dx = x as f32 + 0.5 - ox;
                let dy = y as f32 + 0.5 - oy;
                let u = (cs * dx + sn * dy) / w;
                let v = (-sn * dx + cs * dy) / h;
                if (0. ..1.).contains(&u) && (0. ..1.).contains(&v) {
                    let p = sample(
                        &im,
                        u * im.width() as f32 - 0.5,
                        v * im.height() as f32 - 0.5,
                    );
                    out.get_pixel_mut(x, y).blend(&p);
                }
            }
        }
    }
    Ok(out)
}
