fn main() {
    #[cfg(windows)]
    {
        let mut res = winres::WindowsResource::new();
        let icon_path = std::path::Path::new("assets/icon.ico");
        if icon_path.exists() {
            res.set_icon("assets/icon.ico");
        }
        res.set("ProductName", "AllyDeck");
        res.set("FileDescription", "AllyDeck Handheld Console OS Shell");
        res.set("CompanyName", "Antigravity");
        let _ = res.compile();
    }
}
