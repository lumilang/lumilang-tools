/* json-schema-library's Draft07, the one place it is imported. Plain node sees the package as CommonJS (the class is on `.default`);
 * a bundler (Vite, Rollup) sees its ES module (the class is a named export, and a static `.default` member only draws a warning
 * that it is always undefined). A namespace import with the member named through a constant is right for both. */
import * as jsonSchemaLibrary from "json-schema-library";
import { spend } from "./work.js";

const CJS_DEFAULT = "default";
const Library = jsonSchemaLibrary.Draft07 || jsonSchemaLibrary[CJS_DEFAULT].Draft07;
/** The Draft07 class of json-schema-library, each of its steps counted as work: one costs about what ten of a walk do. */
export class Draft07 extends Library {
  step(...given) { spend(10); return super.step(...given); }
  validate(...given) { spend(10); return super.validate(...given); }
}
