const fs = require('node:fs');
const path = require('node:path');
const { replaceExactlyOnce } = require('./patch-utils.cjs');

const bundlePath = path.resolve(__dirname, '../media/kicanvas.js');
let bundle = fs.readFileSync(bundlePath);

// Render the active library pins even when the schematic omits pin records.
// Saved pin instances supply metadata such as an alternate pin name.
const patches = [
    ['Remove library pin index initialization',
        'this.#e=new Map;this.#t=new Map;Object.assign(this,V(e,a.start("symbol")',
        'this.#t=new Map;Object.assign(this,V(e,a.start("symbol")'],
    ['Remove library pin indexing',
        'for(let r of this.pins)this.#e.set(r.number.text,r);for(let r of this.properties.values())',
        'for(let r of this.properties.values())'],
    ['Find library children for the active unit and body style',
        'static{c(this,"LibSymbol")}#e;#t;get root(){return this.parent instanceof s?this.parent.root:this}has_pin(e){return this.#e.has(e)}pin_by_number(e,t=1){if(this.has_pin(e))return this.#e.get(e);for(let r of this.children)if((r.style==0||r.style==t)&&r.has_pin(e))return r.pin_by_number(e);throw new Error(`No pin numbered ${e} on library symbol ${this.name}`)}',
        `static{c(this,"LibSymbol")}#t;get root(){return this.parent instanceof s?this.parent.root:this}
        children_for(unit, style) {
            const common = this.units.get(0) ?? [];
            const active = this.units.get(unit) ?? [];
            return [...common, ...active].filter(child => child.style === 0 || child.style === style);
        }`],
    ['Read current and legacy body style tokens',
        'a.pair("unit",R.number),a.pair("convert",R.number),a.pair("in_bom",R.boolean)',
        'a.pair("unit",R.number),{...a.pair("body_style",R.number),accepts:["body_style","convert"]},a.pair("in_bom",R.boolean)'],
    ['Allow symbols without an optional value or default instance',
        'this.get_property_text("Value")==null&&this.set_property_text("Value",this.default_instance.value),!this.get_property_text("Footprint")==null&&this.set_property_text("Footprint",this.default_instance.footprint)',
        'this.get_property_text("Value")==null&&this.default_instance&&this.set_property_text("Value",this.default_instance.value)'],
    ['Bind schematic pins to the active library definitions',
        'get unit_pins(){return this.pins.filter(e=>!(this.unit&&e.unit&&this.unit!=e.unit))}',
        `get unit_pins() {
            const library = this.lib_symbol;
            const children = library.children_for(this.unit || 1, this.body_style ?? 1);
            const savedPins = new Map(this.pins.map(pin => [pin.number, pin]));
            return [library, ...children].flatMap(symbol => symbol.pins.map(definition => {
                const number = definition.number.text;
                return Object.assign(new F2(null, this), savedPins.get(number), { number, definition });
            }));
        }`],
    ['Allow pin instances without saved metadata',
        'F2=class{constructor(e,t){this.parent=t;Object.assign(this,V(e,a.start("pin"),a.positional("number",R.string),a.pair("uuid",R.string),a.pair("alternate",R.string)))}static{c(this,"PinInstance")}get definition(){return this.parent.lib_symbol.pin_by_number(this.number,this.parent.convert)}get unit(){return this.definition.unit}}',
        'F2=class{constructor(e,t){this.parent=t;if(e)Object.assign(this,V(e,a.start("pin"),a.positional("number",R.string),a.pair("uuid",R.string),a.pair("alternate",R.string)))}static{c(this,"PinInstance")}}'],
    ['Remove unused pin unit accessor',
        'static{c(this,"PinDefinition")}get unit(){return this.parent.unit}',
        'static{c(this,"PinDefinition")}'],
    ['Use the same library children for symbol graphics and pins',
        'let n=r.units.get(0);n&&this.#e(t,n,i);let o=this.view_painter.current_symbol,l=r.units.get(o?.unit||1);l&&this.#e(t,l,i)}#e(t,r,i=1){for(let n of r)if(!(n.style>0&&i!=n.style))for(let o of n.drawings)this.view_painter.paint_item(t,o)}',
        `const unit = this.view_painter.current_symbol?.unit || 1;
        for (const child of r.children_for(unit, i)) {
            for (const drawing of child.drawings) this.view_painter.paint_item(t, drawing);
        }}`],
    ['Use the parsed schematic body style when painting',
        'let n=r.convert??1;if(this.view_painter.paint_item(t,r.lib_symbol,n)',
        'let n=r.body_style??1;if(this.view_painter.paint_item(t,r.lib_symbol,n)'],
    ['Resolve schematic field variables case-insensitively',
        'resolve_text_var(e){if(this.properties.has(e))return this.properties.get(e)?.shown_text;switch(e){case"REFERENCE":return this.reference;',
        `#resolvingFields = new Set();
        resolve_text_var(e) {
            const name = e.toUpperCase();
            const field = this.properties.get(e) ?? [...this.properties.values()]
                .find(property => property.name.toUpperCase() === name);
            if (field) {
                if (this.#resolvingFields.has(field)) return undefined;
                this.#resolvingFields.add(field);
                try { return field.shown_text; }
                finally { this.#resolvingFields.delete(field); }
            }
            switch(e){case"REFERENCE":return this.reference;`]
];

for (const [label, before, after] of patches) {
    bundle = replaceExactlyOnce(bundle, Buffer.from(before), Buffer.from(after), label);
}
fs.writeFileSync(bundlePath, bundle);
