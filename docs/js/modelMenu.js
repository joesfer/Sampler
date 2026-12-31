import { parseObj } from "./mesh.js";
/** The menu of models, which can also open an OBJ file. */
export class ModelMenu {
    select = document.getElementById("model");
    input = document.getElementById("modelFile");
    onMesh;
    current = "";
    constructor(onMesh, onError) {
        this.onMesh = onMesh;
        const attempt = (work) => work.catch((error) => {
            this.select.value = this.current;
            onError(error);
        });
        this.select.addEventListener("change", () => {
            const name = this.select.value;
            if (name === "open") {
                this.select.value = this.current;
                this.input.click();
            }
            else {
                attempt(this.load(name));
            }
        });
        this.input.addEventListener("change", () => {
            const file = this.input.files?.[0];
            this.input.value = "";
            if (file)
                attempt(this.open(file));
        });
    }
    async load(name) {
        const response = await fetch(`models/${name}.obj`);
        if (!response.ok)
            throw new Error(`The model didn't load (${response.status}).`);
        this.onMesh(parseObj(await response.text()));
        this.select.value = this.current = name;
    }
    async open(file) {
        this.onMesh(parseObj(await file.text()));
        let option = this.select.querySelector('[value="file"]');
        if (!option) {
            option = new Option("", "file");
            this.select.add(option, this.select.options.length - 1);
        }
        option.textContent = file.name;
        this.select.value = this.current = "file";
    }
}
