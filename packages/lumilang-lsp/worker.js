/* The LumiLang language server in a browser web worker; docs/ bundles it. @req WEB-12 */
import { BrowserMessageReader, BrowserMessageWriter, createConnection } from "vscode-languageserver/browser";
import { serve } from "./lsp.js";

serve(createConnection(new BrowserMessageReader(self), new BrowserMessageWriter(self)));
