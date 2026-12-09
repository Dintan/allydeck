use std::collections::HashSet;

const SEQUEL_TOKENS: &[&str] = &[
    "2", "3", "4", "5", "6", "7", "8", "9",
    "ii", "iii", "iv", "v", "vi", "vii",
    "hd", "goty", "definitive", "remake", "remastered",
    "enhanced", "edition", "dlc", "complete", "collection",
];

fn is_sequel_token(t: &str) -> bool {
    SEQUEL_TOKENS.contains(&t) || (!t.is_empty() && t.chars().all(|c| c.is_ascii_digit()))
}

pub fn normalize_title(title: &str) -> String {
    let mut out = String::with_capacity(title.len());
    let mut prev_space = true;
    for ch in title.chars() {
        let lower = ch.to_ascii_lowercase();
        if lower.is_ascii_alphanumeric() {
            out.push(lower);
            prev_space = false;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    out.trim().to_string()
}

pub fn query_aliases(query: &str) -> Vec<String> {
    let n = normalize_title(query);
    if n.is_empty() {
        return vec![];
    }
    let mut aliases = vec![n.clone()];
    for suffix in [" 1", " one", " i"] {
        if let Some(stripped) = n.strip_suffix(suffix) {
            let trimmed = stripped.trim().to_string();
            if !trimmed.is_empty() && !aliases.contains(&trimmed) {
                aliases.push(trimmed);
            }
        }
    }
    aliases
}

pub fn search_query_variants(query: &str) -> Vec<String> {
    let raw = query.trim();
    if raw.is_empty() {
        return vec![];
    }
    let mut variants = vec![raw.to_string()];
    let n = normalize_title(raw);

    for suffix in [" 1", " one", " i"] {
        if n.ends_with(suffix) {
            let trimmed = raw
                .trim_end_matches(|c: char| c.is_whitespace())
                .rsplit_once(' ')
                .map(|(head, _)| head.trim().to_string())
                .unwrap_or_default();
            if !trimmed.is_empty() && !variants.contains(&trimmed) {
                variants.push(trimmed);
            }
        }
    }

    let tokens: Vec<&str> = n.split_whitespace().collect();
    if tokens.len() > 1 {
        let last = *tokens.last().unwrap();
        if matches!(last, "ii" | "iii" | "iv" | "v" | "vi" | "vii" | "one")
            || last.chars().all(|c| c.is_ascii_digit())
        {
            let base = tokens[..tokens.len() - 1].join(" ");
            if !base.is_empty() && base != n && !variants.contains(&base) {
                variants.push(base);
            }
        }
    }

    variants
}

fn score_single(q: &str, c: &str) -> i32 {
    if q.is_empty() || c.is_empty() {
        return 0;
    }
    if q == c {
        return 1000;
    }

    let q_tokens: Vec<&str> = q.split_whitespace().collect();
    let c_tokens: Vec<&str> = c.split_whitespace().collect();
    let q_set: HashSet<&str> = q_tokens.iter().copied().collect();
    let c_set: HashSet<&str> = c_tokens.iter().copied().collect();

    let q_has_sequel = q_tokens.iter().any(|t| is_sequel_token(t));
    let c_has_sequel = c_tokens.iter().any(|t| is_sequel_token(t));

    if let Some(rest) = c.strip_prefix(&format!("{q} ")) {
        let extra: Vec<&str> = rest.split_whitespace().collect();
        if extra.iter().any(|t| is_sequel_token(t)) {
            return 40;
        }
        return (600 - (extra.len() as i32) * 80).max(0);
    }

    if let Some(rest) = q.strip_prefix(&format!("{c} ")) {
        let extra: Vec<&str> = rest.split_whitespace().collect();
        if extra.len() == 1 && matches!(extra[0], "1" | "one" | "i") {
            return if c_has_sequel { 50 } else { 950 };
        }
        return if c_has_sequel { 80 } else { 700 };
    }

    let overlap = q_tokens.iter().filter(|t| c_set.contains(*t)).count() as i32;
    let soft_missing = q_tokens
        .iter()
        .filter(|&&t| {
            if c_set.contains(t) {
                return false;
            }
            if matches!(t, "1" | "one" | "i") && !c_has_sequel {
                return false;
            }
            true
        })
        .count() as i32;

    let extra = c_tokens
        .iter()
        .filter(|&&t| !q_set.contains(t) && !(t == "1" && q_has_sequel))
        .count() as i32;

    let mut sequel_penalty = 0i32;
    for &t in &c_tokens {
        if is_sequel_token(t) && !q_set.contains(t) {
            sequel_penalty += 400;
        }
    }
    for &t in &q_tokens {
        if (SEQUEL_TOKENS.contains(&t)
            || (!t.is_empty() && t.chars().all(|c| c.is_ascii_digit()) && t != "1"))
            && !c_set.contains(t)
        {
            sequel_penalty += 200;
        }
    }

    (overlap * 120 - soft_missing * 80 - extra * 40 - sequel_penalty).max(0)
}

pub fn score_title_match(query: &str, candidate: &str) -> i32 {
    let c = normalize_title(candidate);
    let mut best = 0;
    for q in query_aliases(query) {
        best = best.max(score_single(&q, &c));
    }
    best
}

pub fn is_close_title_match(query: &str, candidate: &str, min_score: i32) -> bool {
    score_title_match(query, candidate) >= min_score
}

pub fn pick_best_title_match<'a, T, F>(
    query: &str,
    items: &'a [T],
    get_name: F,
    min_score: i32,
) -> Option<&'a T>
where
    F: Fn(&T) -> &str,
{
    if items.is_empty() {
        return None;
    }
    let mut best: Option<&T> = None;
    let mut best_score = -1;
    for item in items {
        let score = score_title_match(query, get_name(item));
        if score > best_score {
            best_score = score;
            best = Some(item);
        }
    }
    if best_score < min_score {
        if best_score >= 100 {
            best
        } else {
            None
        }
    } else {
        best
    }
}
