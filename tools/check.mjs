let failed = 0, total = 0;
export const check = (name, ok, detail = "") => { total++; if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail !== "" ? "  " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""}`); };
export const done = () => { console.log(`${total - failed}/${total} passed`); process.exitCode = failed ? 1 : 0; };
