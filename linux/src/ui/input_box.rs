//! Single-line UTF-8 text editor state for input `Modal` prompts,
//! supporting caret movement, word navigation, Shift-selection, and cut/copy/paste.

#[derive(Debug, Clone, Default)]
pub struct InputBox {
    text: String,
    /// Byte offset of the caret (always on a UTF-8 char boundary).
    caret: usize,
    /// Optional selection anchor byte offset (always on a UTF-8 char boundary).
    anchor: Option<usize>,
}

impl InputBox {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn text(&self) -> &str {
        &self.text
    }

    pub fn caret(&self) -> usize {
        self.caret
    }

    /// Returns `(start, end)` byte range if a non-empty selection is active.
    pub fn selection_range(&self) -> Option<(usize, usize)> {
        let a = self.anchor?;
        if a == self.caret {
            None
        } else {
            Some((a.min(self.caret), a.max(self.caret)))
        }
    }

    pub fn selected_text(&self) -> Option<&str> {
        let (s, e) = self.selection_range()?;
        Some(&self.text[s..e])
    }

    pub fn clear_selection(&mut self) {
        self.anchor = None;
    }

    pub fn select_all(&mut self) {
        if self.text.is_empty() {
            self.anchor = None;
            self.caret = 0;
        } else {
            self.anchor = Some(0);
            self.caret = self.text.len();
        }
    }

    pub fn set_text(&mut self, value: &str) {
        self.text = value.to_string();
        self.caret = self.text.len();
        self.anchor = None;
    }

    /// Delete active selection if any. Returns true if text was modified.
    pub fn delete_selection(&mut self) -> bool {
        let Some((s, e)) = self.selection_range() else {
            self.anchor = None;
            return false;
        };
        self.text.drain(s..e);
        self.caret = s;
        self.anchor = None;
        true
    }

    pub fn insert_str(&mut self, s: &str) {
        self.delete_selection();
        self.text.insert_str(self.caret, s);
        self.caret += s.len();
    }

    pub fn insert_char(&mut self, ch: char) {
        self.delete_selection();
        self.text.insert(self.caret, ch);
        self.caret += ch.len_utf8();
    }

    pub fn backspace(&mut self) -> bool {
        if self.delete_selection() {
            return true;
        }
        if self.caret == 0 {
            return false;
        }
        let prev = self.prev_char_boundary(self.caret);
        self.text.drain(prev..self.caret);
        self.caret = prev;
        true
    }

    pub fn delete_forward(&mut self) -> bool {
        if self.delete_selection() {
            return true;
        }
        if self.caret >= self.text.len() {
            return false;
        }
        let next = self.next_char_boundary(self.caret);
        self.text.drain(self.caret..next);
        true
    }

    pub fn delete_word_backward(&mut self) -> bool {
        if self.delete_selection() {
            return true;
        }
        if self.caret == 0 {
            return false;
        }
        let prev = self.prev_word_boundary(self.caret);
        self.text.drain(prev..self.caret);
        self.caret = prev;
        true
    }

    pub fn kill_to_end(&mut self) -> bool {
        if self.caret >= self.text.len() {
            return false;
        }
        self.text.truncate(self.caret);
        self.anchor = None;
        true
    }

    pub fn move_left(&mut self, extend: bool) {
        if !extend && let Some((s, _)) = self.selection_range() {
            self.caret = s;
            self.anchor = None;
            return;
        }
        self.prepare_move(extend);
        if self.caret > 0 {
            self.caret = self.prev_char_boundary(self.caret);
        }
    }

    pub fn move_right(&mut self, extend: bool) {
        if !extend && let Some((_, e)) = self.selection_range() {
            self.caret = e;
            self.anchor = None;
            return;
        }
        self.prepare_move(extend);
        if self.caret < self.text.len() {
            self.caret = self.next_char_boundary(self.caret);
        }
    }

    pub fn move_word_left(&mut self, extend: bool) {
        self.prepare_move(extend);
        self.caret = self.prev_word_boundary(self.caret);
    }

    pub fn move_word_right(&mut self, extend: bool) {
        self.prepare_move(extend);
        self.caret = self.next_word_boundary(self.caret);
    }

    pub fn move_home(&mut self, extend: bool) {
        self.prepare_move(extend);
        self.caret = 0;
    }

    pub fn move_end(&mut self, extend: bool) {
        self.prepare_move(extend);
        self.caret = self.text.len();
    }

    pub fn clear(&mut self) {
        self.text.clear();
        self.caret = 0;
        self.anchor = None;
    }

    fn prepare_move(&mut self, extend: bool) {
        if extend {
            if self.anchor.is_none() {
                self.anchor = Some(self.caret);
            }
        } else {
            self.anchor = None;
        }
    }

    fn prev_char_boundary(&self, idx: usize) -> usize {
        let mut i = idx.saturating_sub(1);
        while i > 0 && !self.text.is_char_boundary(i) {
            i -= 1;
        }
        i
    }

    fn next_char_boundary(&self, idx: usize) -> usize {
        let mut i = (idx + 1).min(self.text.len());
        while i < self.text.len() && !self.text.is_char_boundary(i) {
            i += 1;
        }
        i
    }

    fn prev_word_boundary(&self, idx: usize) -> usize {
        let mut i = idx;
        while i > 0 {
            let p = self.prev_char_boundary(i);
            let ch = self.text[p..i].chars().next().unwrap_or(' ');
            if !ch.is_whitespace() {
                break;
            }
            i = p;
        }
        while i > 0 {
            let p = self.prev_char_boundary(i);
            let ch = self.text[p..i].chars().next().unwrap_or(' ');
            if ch.is_whitespace() {
                break;
            }
            i = p;
        }
        i
    }

    fn next_word_boundary(&self, idx: usize) -> usize {
        let len = self.text.len();
        let mut i = idx;
        while i < len {
            let n = self.next_char_boundary(i);
            let ch = self.text[i..n].chars().next().unwrap_or(' ');
            if ch.is_whitespace() {
                break;
            }
            i = n;
        }
        while i < len {
            let n = self.next_char_boundary(i);
            let ch = self.text[i..n].chars().next().unwrap_or(' ');
            if !ch.is_whitespace() {
                break;
            }
            i = n;
        }
        i
    }
}
