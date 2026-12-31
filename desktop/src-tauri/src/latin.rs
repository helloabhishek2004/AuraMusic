//! Writes words from other scripts in English letters, on this PC. "मुझको" becomes "mujhko".

/// The scripts of India share one layout, 128 letters apart, from Devanagari to Malayalam.
const FIRST: u32 = 0x0900;
const LAST: u32 = 0x0D7F;
const BENGALI: u32 = 1;
/// Devanagari, Bengali, Gurmukhi and Gujarati leave out the "a" at the end of a word.
const SILENT_A: std::ops::Range<u32> = 0..4;
const MALAYALAM: u32 = 8;

fn consonant(place: u32) -> Option<&'static str> {
    const LETTERS: [&str; 37] = [
        "k", "kh", "g", "gh", "ng", "ch", "chh", "j", "jh", "ny", "t", "th", "d", "dh", "n", "t", "th", "d", "dh", "n",
        "n", "p", "ph", "b", "bh", "m", "y", "r", "r", "l", "l", "zh", "v", "sh", "sh", "s", "h",
    ];
    match place {
        0x15..=0x39 => Some(LETTERS[place as usize - 0x15]),
        0x4E => Some("t"),
        0x58 => Some("q"),
        0x59 => Some("kh"),
        0x5A => Some("g"),
        0x5B => Some("z"),
        0x5C => Some("r"),
        0x5D => Some("rh"),
        0x5E => Some("f"),
        0x5F => Some("y"),
        _ => None,
    }
}

/// A vowel on its own, or the same one as a sign, which is 0x38 further on
fn vowel(place: u32) -> Option<&'static str> {
    Some(match place {
        0x05 | 0x06 => "a",
        0x07 | 0x08 => "i",
        0x09 | 0x0A => "u",
        0x0B => "ri",
        0x0D..=0x0F => "e",
        0x10 => "ai",
        0x11..=0x13 => "o",
        0x14 => "au",
        _ => return None,
    })
}

#[derive(Default)]
struct Sound {
    start: String,
    vowel: &'static str,
    /// The vowel is the "a" that is never written
    unwritten: bool,
    end: &'static str,
}

fn indic(word: &[char], block: u32) -> String {
    let mut sounds: Vec<Sound> = Vec::new();
    let mut double = false;
    for letter in word {
        let place = (*letter as u32 - FIRST) % 0x80;
        if block == MALAYALAM && (0x7A..=0x7F).contains(&place) {
            let start = ["n", "n", "r", "l", "l", "k"][place as usize - 0x7A].to_string();
            sounds.push(Sound {
                start,
                ..Sound::default()
            });
        } else if let Some(start) = consonant(place) {
            let mut start = start.to_string();
            if std::mem::take(&mut double) {
                start = format!("{}{start}", &start[..1]);
            }
            let ends = place == 0x4E;
            sounds.push(Sound {
                start,
                vowel: match (ends, block) {
                    (true, _) => "",
                    (_, BENGALI) => "o",
                    _ => "a",
                },
                unwritten: !ends,
                end: "",
            });
        } else if let Some(vowel) = vowel(place) {
            sounds.push(Sound {
                vowel,
                ..Sound::default()
            });
        } else if (0x66..=0x6F).contains(&place) {
            let digit = char::from_digit(place - 0x66, 10).unwrap_or_default();
            sounds.push(Sound {
                start: digit.to_string(),
                ..Sound::default()
            });
        } else if place == 0x71 && block == 2 {
            double = true;
        } else if let Some(last) = sounds.last_mut() {
            match place {
                0x3C => {
                    let changed = match last.start.as_str() {
                        "k" => "q",
                        "j" => "z",
                        "ph" => "f",
                        "d" => "r",
                        "dh" => "rh",
                        "y" => "y",
                        other => other,
                    };
                    last.start = changed.to_string();
                }
                0x01 | 0x02 | 0x70 => last.end = "n",
                0x03 => last.end = "h",
                0x4D => (last.vowel, last.unwritten) = ("", false),
                0x57 => (last.vowel, last.unwritten) = ("au", false),
                _ => {
                    if let Some(sign) = place.checked_sub(0x38).and_then(vowel) {
                        (last.vowel, last.unwritten) = (sign, false);
                    }
                }
            }
        }
    }
    let count = sounds.len();
    if SILENT_A.contains(&block) && count > 1 {
        for at in (1..count).rev() {
            let spoken = |sound: &Sound| !sound.vowel.is_empty();
            let quiet = match sounds.get(at + 1) {
                None => true,
                Some(next) => {
                    let before = &sounds[at - 1];
                    spoken(next) && !next.start.is_empty() && spoken(before) && before.end.is_empty()
                }
            };
            let sound = &mut sounds[at];
            if sound.unwritten && sound.end.is_empty() && quiet {
                sound.vowel = "";
            }
        }
    }
    let mut out = String::new();
    for (at, sound) in sounds.iter().enumerate() {
        out += &sound.start;
        out += sound.vowel;
        let next = sounds.get(at + 1).map(|next| next.start.as_str());
        let lips = next.is_some_and(|start| start.starts_with(['p', 'b', 'm']));
        let hums = next.is_none() && !SILENT_A.contains(&block);
        out += if sound.end == "n" && (lips || hums) {
            "m"
        } else {
            sound.end
        };
    }
    out
}

fn is_kana(letter: char) -> bool {
    matches!(letter, '\u{3040}'..='\u{30FF}')
}

fn is_han(letter: char) -> bool {
    matches!(letter, '\u{4E00}'..='\u{9FFF}')
}

/// A Korean syllable is a number made of its first, middle and last sound.
fn korean(letter: char) -> Option<String> {
    const FIRST: [&str; 19] = [
        "g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h",
    ];
    const MIDDLE: [&str; 21] = [
        "a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu",
        "eu", "ui", "i",
    ];
    const LAST: [&str; 28] = [
        "", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "p", "l", "m", "p", "p", "t", "t", "ng",
        "t", "t", "k", "t", "p", "t",
    ];
    let place = (letter as usize).checked_sub(0xAC00).filter(|place| *place < 11172)?;
    let (first, middle, last) = (place / 588, place % 588 / 28, place % 28);
    Some([FIRST[first], MIDDLE[middle], LAST[last]].concat())
}

/// How Chinese characters are read in Japanese can't be told from the characters, so those lines stay.
pub fn write(line: &str, japanese: bool) -> String {
    if japanese && line.chars().any(is_han) {
        return line.to_string();
    }
    let letters: Vec<char> = line.chars().collect();
    let mut out = String::new();
    let mut at = 0;
    while at < letters.len() {
        let code = letters[at] as u32;
        // Its own punctuation, the danda, belongs to no word.
        if (FIRST..=LAST).contains(&code) && !matches!(code, 0x0964 | 0x0965) {
            let block = (code - FIRST) / 0x80;
            let inside = |letter: &char| {
                let code = *letter as u32;
                let joiner = matches!(code, 0x200C | 0x200D);
                let same = (FIRST..=LAST).contains(&code) && (code - FIRST) / 0x80 == block;
                joiner || (same && !matches!(code, 0x0964 | 0x0965))
            };
            let end = at + letters[at..].iter().take_while(|letter| inside(letter)).count();
            let word: Vec<char> = letters[at..end]
                .iter()
                .copied()
                .filter(|l| (*l as u32) <= LAST)
                .collect();
            out += &indic(&word, block);
            at = end;
        } else {
            // Chinese is written without spaces, and its syllables need them.
            if is_han(letters[at]) && out.ends_with(|last: char| last.is_alphanumeric()) {
                out.push(' ');
            }
            match korean(letters[at]) {
                Some(sounds) => out += &sounds,
                None => out += any_ascii::any_ascii_char(letters[at]),
            }
            at += 1;
        }
    }
    out
}

pub fn has_kana(text: &str) -> bool {
    text.chars().any(is_kana)
}

/// Whether most of the letters are ones that English uses, with or without accents
pub fn is_latin(text: &str) -> bool {
    let (mut latin, mut other) = (0, 0);
    for letter in text.chars().filter(|letter| letter.is_alphabetic()) {
        if (letter as u32) < 0x0250 || matches!(letter, '\u{1E00}'..='\u{1EFF}') {
            latin += 1;
        } else {
            other += 1;
        }
    }
    latin >= other
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_are_written_as_they_sound() {
        for (from, to) in [
            ("मुझको इतना बताए कोई", "mujhko itna batae koi"),
            ("कमल, समझना पत्थर", "kamal, samajhna patthar"),
            ("ज़िंदगी में", "zindagi men"),
            ("മലയാളം", "malayalam"),
            ("അവൻ", "avan"),
            ("தமிழ்", "tamizh"),
            ("ਪੱਕਾ", "pakka"),
            ("Привет", "Privet"),
            ("사랑", "sarang"),
            ("你好", "Ni Hao"),
            ("Plain words", "Plain words"),
        ] {
            assert_eq!(write(from, false), to);
        }
        assert_eq!(write("愛してる", true), "愛してる");
        assert!(has_kana("愛してる") && !has_kana("你好"));
        assert!(is_latin("Mujhko itna") && is_latin("Déjà vu") && !is_latin("मुझको yeah"));
    }
}
