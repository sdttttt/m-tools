/* @refresh reload */
import { render } from "@solidjs/web";
import "@primer/css/dist/primer.css";
import "./index.css";
import App from "./App";

const root = document.getElementById("root");
if (!root) throw new Error("#root not found");

render(() => <App />, root);
