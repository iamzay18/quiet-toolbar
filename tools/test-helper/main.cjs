// Test only: gives the scripts in tools/ the CodeMirror instances Obsidian itself uses, and a
// plain `showTooltip` of the same size as the toolbar to compare positions with.
const { Plugin } = require("obsidian");
const state = require("@codemirror/state"), view = require("@codemirror/view");
module.exports = class extends Plugin {
  onload() {
    const slot = [];
    this.registerEditorExtension(slot);
    const create = () => {
      const dom = document.createElement("div");
      dom.className = "plain-tooltip";
      // Size an inner element: CodeMirror manages the outer one's height itself.
      dom.createDiv().style.cssText = "width:208px;height:40px;background:tomato";
      return { dom };
    };
    const tip = (s) => (s.selection.main.empty ? null : { pos: s.selection.main.from, end: s.selection.main.to, above: true, create });
    const field = state.StateField.define({ create: tip, update: (v, tr) => (tr.docChanged || tr.selection ? tip(tr.state) : v), provide: (f) => view.showTooltip.from(f) });
    window.__ob = require("obsidian");
    window.__cm = { state, view, language: require("@codemirror/language"), commands: require("@codemirror/commands") };
    window.__plain = (on) => { slot.length = 0; if (on) slot.push(field); this.app.workspace.updateOptions(); };
  }
  onunload() { delete window.__cm; delete window.__plain; delete window.__ob; }
};
