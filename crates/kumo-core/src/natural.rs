//! Natural ordering of archive entry paths.

use std::cmp::Ordering;

/// Compares two entry paths in natural order: folder by folder, ignoring case,
/// with digit runs compared as integers of any size. Ties fall back to a byte
/// comparison so the order is total and stable.
pub fn compare_paths(a: &str, b: &str) -> Ordering {
    let mut sa = a.split('/');
    let mut sb = b.split('/');
    loop {
        match (sa.next(), sb.next()) {
            (None, None) => return a.as_bytes().cmp(b.as_bytes()),
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(x), Some(y)) => match compare_segment(x, y) {
                Ordering::Equal => continue,
                other => return other,
            },
        }
    }
}

#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum Token<'a> {
    // Digits sort before text at the same position.
    Digits(&'a str),
    Text(String),
}

fn tokens(s: &str) -> Vec<Token<'_>> {
    let mut out = Vec::new();
    let mut start = 0;
    let bytes = s.as_bytes();
    while start < bytes.len() {
        let digit = bytes[start].is_ascii_digit();
        let mut end = start;
        while end < bytes.len() && bytes[end].is_ascii_digit() == digit {
            end += 1;
        }
        // Digit runs are ASCII; text runs end on a digit, an ASCII byte, so both are char boundaries.
        let run = &s[start..end];
        out.push(if digit {
            Token::Digits(run.trim_start_matches('0'))
        } else {
            Token::Text(run.to_lowercase())
        });
        start = end;
    }
    out
}

fn compare_digits(a: &str, b: &str) -> Ordering {
    a.len().cmp(&b.len()).then_with(|| a.cmp(b))
}

fn compare_segment(a: &str, b: &str) -> Ordering {
    let (ta, tb) = (tokens(a), tokens(b));
    for (x, y) in ta.iter().zip(tb.iter()) {
        let ord = match (x, y) {
            (Token::Digits(m), Token::Digits(n)) => compare_digits(m, n),
            _ => x.cmp(y),
        };
        if ord != Ordering::Equal {
            return ord;
        }
    }
    ta.len().cmp(&tb.len())
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    fn sorted(v: &[&str]) -> Vec<String> {
        let mut v: Vec<String> = v.iter().map(|s| s.to_string()).collect();
        v.sort_by(|a, b| compare_paths(a, b));
        v
    }

    #[test]
    fn ca05_plain_numbers() {
        assert_eq!(
            sorted(&["10.jpg", "2.jpg", "1.jpg"]),
            ["1.jpg", "2.jpg", "10.jpg"]
        );
    }

    #[test]
    fn ca05_prefix_and_case() {
        assert_eq!(
            sorted(&["p010.png", "p9.png", "P02.png", "p1.PNG"]),
            ["p1.PNG", "P02.png", "p9.png", "p010.png"]
        );
    }

    #[test]
    fn ca05_folders() {
        assert_eq!(
            sorted(&["Ch10/01.jpg", "ch2/02.jpg", "ch2/01.jpg"]),
            ["ch2/01.jpg", "ch2/02.jpg", "Ch10/01.jpg"]
        );
    }

    #[test]
    fn ca05_segment_wise() {
        assert_eq!(
            sorted(&["a b/1.jpg", "a/2.jpg", "a/1.jpg"]),
            ["a/1.jpg", "a/2.jpg", "a b/1.jpg"]
        );
    }

    #[test]
    fn ca05_big_integers() {
        assert_eq!(
            sorted(&[
                "100000000000000000000000.jpg",
                "99999999999999999999999.jpg"
            ]),
            [
                "99999999999999999999999.jpg",
                "100000000000000000000000.jpg"
            ]
        );
    }

    proptest! {
        #[test]
        fn total_order(a in "[a-cA-C0-9/ .]{0,8}", b in "[a-cA-C0-9/ .]{0,8}", c in "[a-cA-C0-9/ .]{0,8}") {
            prop_assert_eq!(compare_paths(&a, &b), compare_paths(&b, &a).reverse());
            prop_assert_eq!(compare_paths(&a, &b) == Ordering::Equal, a == b);
            if compare_paths(&a, &b) != Ordering::Greater && compare_paths(&b, &c) != Ordering::Greater {
                prop_assert_ne!(compare_paths(&a, &c), Ordering::Greater);
            }
        }
    }
}
