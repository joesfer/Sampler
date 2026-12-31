import { parseObj, type Mesh } from "./mesh.ts";

/** The menu of models, which can also open an OBJ file. */
export class ModelMenu {
	private readonly select = document.getElementById("model") as HTMLSelectElement;
	private readonly input = document.getElementById("modelFile") as HTMLInputElement;
	private readonly onMesh: (mesh: Mesh) => void;
	private current = "";

	constructor(onMesh: (mesh: Mesh) => void, onError: (error: Error) => void) {
		this.onMesh = onMesh;
		const attempt = (work: Promise<void>) => work.catch((error: Error) => {
			this.select.value = this.current;
			onError(error);
		});
		this.select.addEventListener("change", () => {
			const name = this.select.value;
			if (name === "open") {
				this.select.value = this.current;
				this.input.click();
			} else {
				attempt(this.load(name));
			}
		});
		this.input.addEventListener("change", () => {
			const file = this.input.files?.[0];
			this.input.value = "";
			if (file) attempt(this.open(file));
		});
	}

	async load(name: string): Promise<void> {
		const response = await fetch(`models/${name}.obj`);
		if (!response.ok) throw new Error(`The model didn't load (${response.status}).`);
		this.onMesh(parseObj(await response.text()));
		this.select.value = this.current = name;
	}

	private async open(file: File): Promise<void> {
		this.onMesh(parseObj(await file.text()));
		let option = this.select.querySelector<HTMLOptionElement>('[value="file"]');
		if (!option) {
			option = new Option("", "file");
			this.select.add(option, this.select.options.length - 1);
		}
		option.textContent = file.name;
		this.select.value = this.current = "file";
	}
}
