# AUT-3 — A file dropped into the LumiLang scratchpad is untrusted data, is refused for a named reason when unsafe, and cannot leave the pad

## need

The user drags files into the scratchpad and the AI reads them; a path with
traversal, a symlink, an oversized or disguised file, or text that gives orders
would reach outside the pad or steer the AI. Each is refused or marked before
anything is stored, and no content is ever executed or fetched.

## accepts

- Upload and write corpus tests refuse with a named reason: `../` and absolute names, a symlink out of the pad, a file over the size limit, a type outside the allowed list judged by content not extension, and a request without the token.
- Each refusal rule has a mutant that removes it and makes its test fail.
- Uploads land in `inbox/` and never replace an existing file, and reading one reports it as untrusted.

## note

Withdrawn 2026-10-16: the plugin was not commissioned.
