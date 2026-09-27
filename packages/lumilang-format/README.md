# @lumilang/format

LumiLang's formatter for JSON and XML documents: layout and expression spacing only, and it refuses (throws) rather than return text that parses to a different document. The language server and the docs editor format with it.

```sh
lumilang-format doc.lumi.json              # print the formatted document
lumilang-format --check a.lumi.json b.xml  # exit 1 naming each file not formatted
lumilang-format --write *.lumi.json        # rewrite in place
lumilang-format --stdin json|xml            # stdin to stdout
```

```js
import { formatJson, formatXml } from "@lumilang/format";
```
