//! Single-line UTF-8 text editor state for input `Modal` prompts.

#[derive(Debug, Clone, Default)]
pub struct InputBox {
    text: String,
    /// Byte offset of the caret (always on a UTF-8 char boundary).
    caret: usize,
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

    pub fn set_text(&mut self, value: &str) {
        self.text = value.to_string();
        self.caret = self.text.len();
    }

    pub fn insert_str(&mut self, s: &str) {
        self.text.insert_str(self.caret, s);
        self.caret += s.len();
    }

    pub fn insert_char(&mut self, ch: char) {
        self.text.insert(self.caret, ch);
        self.caret += ch.len_utf8();
    }

    pub fn backspace(&mut self) -> bool {
        if self.caret == 0 {
            return false;
        }
        let prev = self.prev_char_boundary(self.caret);
        self.text.drain(prev..self.caret);
        self.caret = prev;
        true
    }

    pub fn delete_forward(&mut self) -> bool {
        if self.caret >= self.text.len() {
            return false;
        }
        let next = self.next_char_boundary(self.caret);
        self.text.drain(self.caret..next);
        true
    }

    pub fn move_left(&mut self) {
        if self.caret > 0 {
            self.caret = self.prev_char_boundary(self.caret);
        }
    }

    pub fn move_right(&mut self) {
        if self.caret < self.text.len() {
            self.caret = self.next_char_boundary(self.caret);
        }
    }

    pub fn move_home(&mut self) {
        self.caret = 0;
    }

    pub fn move_end(&mut self) {
        self.caret = self.text.len();
    }

    pub fn clear(&mut self) {
        self.text.clear();
        self.caret = 0;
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
}
