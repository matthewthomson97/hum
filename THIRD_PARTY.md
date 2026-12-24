# Other people's work in Hum

## roon-api-reverse-engineering, by Arthur Soares
How the stream quality connection works, and the greeting it opens with (`src-tauri/src/quality.rs`), come from
https://github.com/arthursoares/roon-api-reverse-engineering, under this licence:

MIT License

Copyright (c) 2026 Arthur Soares

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## deep-roon-mcp, by René Bouwmeester
How songs are moved in the queue (`src-tauri/src/lineup.rs`), and parts of the same reader, were worked out with the help of https://github.com/renebouwmeester/deep-roon-mcp, licensed
under the Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0). The code here is a new Rust version, not a copy. Copyright 2026 René Bouwmeester.

## unified-hifi-control, by Open Horizon Labs
Which method Roon's own apps get lyrics with, and what the answer's parts are called (`src-tauri/src/lyrics.rs`), was learned from
https://github.com/open-horizon-labs/unified-hifi-control. None of its code is used here.

## llama.cpp and Gemma 4, only if mood playlists are switched on
hum doesn't contain these. It downloads them when asked to, from where they're published:
llama.cpp (https://github.com/ggml-org/llama.cpp), under the MIT License, copyright (c) 2023-2026 The ggml authors, and
Gemma 4 26B by Google (https://ai.google.dev/gemma), under the Apache License 2.0
(https://www.apache.org/licenses/LICENSE-2.0), in the 4-bit form published as `ai/gemma4` on Docker Hub.

Hum isn't made or endorsed by Roon Labs. Roon is their trademark.
