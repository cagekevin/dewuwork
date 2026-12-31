use crate::state::{bad, Failure};

pub(crate) const ASSET_PART_MAX_BYTES: usize = 100;
pub(crate) const ASSET_FILENAME_MAX_BYTES: usize = 220;
pub(crate) const PROJECT_CODE_MAX_BYTES: usize = 100;
pub(crate) const PROJECT_BARCODE_MAX_BYTES: usize = 100;
pub(crate) const PROJECT_DETAILS_MAX_BYTES: usize = 500;

pub(crate) struct AssetFields {
    pub library: String,
    pub barcode: String,
    pub name: String,
}

pub(crate) struct ProjectFields {
    pub code: String,
    pub barcode: String,
    pub details: String,
}

pub(crate) fn valid_part(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= ASSET_PART_MAX_BYTES
        && value != "."
        && value != ".."
        && !value.ends_with([' ', '.'])
        && !value
            .chars()
            .any(|c| c.is_control() || "/\\:*?\"<>|".contains(c))
        && !matches!(
            value
                .split('.')
                .next()
                .unwrap_or("")
                .to_ascii_uppercase()
                .as_str(),
            "CON"
                | "PRN"
                | "AUX"
                | "NUL"
                | "COM1"
                | "COM2"
                | "COM3"
                | "COM4"
                | "COM5"
                | "COM6"
                | "COM7"
                | "COM8"
                | "COM9"
                | "LPT1"
                | "LPT2"
                | "LPT3"
                | "LPT4"
                | "LPT5"
                | "LPT6"
                | "LPT7"
                | "LPT8"
                | "LPT9"
        )
}

pub(crate) fn normalize_asset_fields(
    library: &str,
    barcode: &str,
    name: &str,
) -> Result<AssetFields, Failure> {
    let library = library.trim().to_owned();
    let barcode = barcode.trim().to_owned();
    let name = name.trim().to_owned();
    if !valid_part(&library) {
        return Err(bad(&format!("品牌素材库无效：不能为空、超过 {ASSET_PART_MAX_BYTES} 字节或包含 / \\ : * ? \" < > | 等字符")));
    }
    if !barcode.is_empty() {
        if barcode.contains('_') {
            return Err(bad("条码不能包含下划线"));
        }
        if !valid_part(&barcode) {
            return Err(bad(&format!("条码无效：超过 {ASSET_PART_MAX_BYTES} 字节或包含 / \\ : * ? \" < > | 等字符")));
        }
    }
    if !valid_part(&name) {
        return Err(bad(&format!("名称无效：不能为空、超过 {ASSET_PART_MAX_BYTES} 字节或包含 / \\ : * ? \" < > | 等字符")));
    }
    if format!("{barcode}_{name}").len() > ASSET_FILENAME_MAX_BYTES {
        return Err(bad(&format!("条码和名称合计不能超过 {ASSET_FILENAME_MAX_BYTES} 字节")));
    }
    Ok(AssetFields {
        library,
        barcode,
        name,
    })
}

pub(crate) fn normalize_project_code(code: &str) -> Result<String, Failure> {
    let code = code.trim().to_owned();
    if code.is_empty() {
        return Err(bad("项目名称不能为空"));
    }
    if code.len() > PROJECT_CODE_MAX_BYTES {
        return Err(bad(&format!("项目名称过长（最多 {PROJECT_CODE_MAX_BYTES} 字节）")));
    }
    Ok(code)
}

pub(crate) fn normalize_project_fields(
    code: &str,
    barcode: &str,
    details: &str,
) -> Result<ProjectFields, Failure> {
    let code = code.trim().to_owned();
    let barcode = barcode.trim().to_owned();
    let details = details.trim().to_owned();
    if code.is_empty() {
        return Err(bad("请填写商品编码"));
    }
    if code.len() > PROJECT_CODE_MAX_BYTES {
        return Err(bad(&format!("商品编码过长（最多 {PROJECT_CODE_MAX_BYTES} 字节）")));
    }
    if barcode.len() > PROJECT_BARCODE_MAX_BYTES {
        return Err(bad(&format!("条码过长（最多 {PROJECT_BARCODE_MAX_BYTES} 字节）")));
    }
    if details.len() > PROJECT_DETAILS_MAX_BYTES {
        return Err(bad(&format!("产品明细过长（最多 {PROJECT_DETAILS_MAX_BYTES} 字节）")));
    }
    Ok(ProjectFields {
        code,
        barcode,
        details,
    })
}