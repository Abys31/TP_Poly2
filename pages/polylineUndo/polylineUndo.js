// ===== imports & stage =====
import Konva from "konva";
import { createMachine, interpret } from "xstate";

// Stage + calques
const stage = new Konva.Stage({
  container: "container",
  width: 400,
  height: 400,
});

const dessin = new Konva.Layer();      // calque définitif
const temporaire = new Konva.Layer();  // calque construction
stage.add(dessin);
stage.add(temporaire);

// ===== Pattern Command =====
class Command {
  execute() { throw new Error("execute() not implemented"); }
  undo()    { throw new Error("undo() not implemented"); }
}

class ConcreteCommand extends Command {
  // ICI: line d'abord, puis layer (comme tu l'appelles)
  constructor(line, layer) {
    super();
    this.line = line;     // Konva.Line
    this.layer = layer;   // Konva.Layer
    this._added = false;
  }
  execute() {
    if (this._added) return;
    this.layer.add(this.line);
    this.layer.draw();
    this._added = true;
  }
  undo() {
    if (!this._added) return;
    this.line.remove();
    this.layer.draw();
    this._added = false;
  }
}

class UndoManager {
  constructor() {
    this.undoStack = [];
    this.redoStack = [];
    this._ui = null;
  }
  execute(cmd) {
    cmd.execute();
    this.undoStack.push(cmd);
    this.redoStack.length = 0; // un nouvel acte invalide le redo
    this._notify();
  }
  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }
  undo() {
    if (!this.canUndo()) return;
    const cmd = this.undoStack.pop();
    cmd.undo();
    this.redoStack.push(cmd);
    this._notify();
  }
  redo() {
    if (!this.canRedo()) return;
    const cmd = this.redoStack.pop();
    cmd.execute();
    this.undoStack.push(cmd);
    this._notify();
  }
  // optionnel : lie les boutons pour activer/désactiver
  bindButtons(undoBtn, redoBtn) {
    this._ui = { undoBtn, redoBtn };
    this._notify();
  }
  _notify() {
    if (!this._ui) return;
    const { undoBtn, redoBtn } = this._ui;
    if (undoBtn) undoBtn.disabled = !this.canUndo();
    if (redoBtn) redoBtn.disabled = !this.canRedo();
  }
}

const undoManager = new UndoManager();

// ===== Polyline builder (XState) =====
const MAX_POINTS = 10;
let polyline; // polyline en cours

const polylineMachine = createMachine(
  {
    id: "polyLine",
    initial: "idle",
    states: {
      idle: {
        on: {
          MOUSECLICK: { target: "onePoint", actions: "createLine" },
        },
      },
      onePoint: {
        on: {
          MOUSECLICK: { target: "manyPoints", actions: "addPoint" },
          MOUSEMOVE:  { actions: "setLastPoint" },
          Escape:     { target: "idle", actions: "abandon" },
        },
      },
      manyPoints: {
        on: {
          MOUSECLICK: [
            { actions: "addPoint", cond: "pasPlein" },
            { target: "idle", actions: ["addPoint", "saveLine"] },
          ],
          MOUSEMOVE: { actions: "setLastPoint" },
          Escape:    { target: "idle", actions: "abandon" },
          Enter:     { target: "idle", actions: "saveLine" },
          Backspace: [
            {
              target: "manyPoints",
              actions: "removeLastPoint",
              cond: "plusDeDeuxPoints",
              internal: true,
            },
            { target: "onePoint", actions: "removeLastPoint" },
          ],
        },
      },
    },
  },
  {
    actions: {
      createLine: () => {
        const pos = stage.getPointerPosition();
        polyline = new Konva.Line({
          points: [pos.x, pos.y, pos.x, pos.y],
          stroke: "red",
          strokeWidth: 2,
        });
        temporaire.add(polyline);
      },
      setLastPoint: () => {
        const pos = stage.getPointerPosition();
        const currentPoints = polyline.points();
        const size = currentPoints.length;
        const newPoints = currentPoints.slice(0, size - 2);
        polyline.points(newPoints.concat([pos.x, pos.y]));
        temporaire.batchDraw();
      },
      saveLine: () => {
        // 1) retirer de la couche temporaire & figer la polyline
        polyline.remove();
        const currentPoints = polyline.points();
        const size = currentPoints.length;
        const newPoints = currentPoints.slice(0, size - 2); // retire le point provisoire
        polyline.points(newPoints);
        polyline.stroke("black");

        // 2) exécuter via UndoManager (et l'empiler)
        const cmd = new ConcreteCommand(polyline, dessin); // line puis layer
        undoManager.execute(cmd);

        polyline = null; // éviter de réutiliser l'objet
      },
      addPoint: () => {
        const pos = stage.getPointerPosition();
        const currentPoints = polyline.points();
        const newPoints = [...currentPoints, pos.x, pos.y];
        polyline.points(newPoints);
        temporaire.batchDraw();
      },
      abandon: () => {
        polyline.remove();
        temporaire.batchDraw();
      },
      removeLastPoint: () => {
        const currentPoints = polyline.points();
        const size = currentPoints.length;
        const provisoire = currentPoints.slice(size - 2, size);
        const oldPoints = currentPoints.slice(0, size - 4);
        polyline.points(oldPoints.concat(provisoire));
        temporaire.batchDraw();
      },
    },
    guards: {
      pasPlein: () => polyline.points().length < MAX_POINTS * 2,
      plusDeDeuxPoints: () => polyline.points().length > 6,
    },
  }
);

// service XState
const polylineService = interpret(polylineMachine)
  .onTransition((state) => console.log("Current state:", state.value))
  .start();

// événements souris/clavier
stage.on("click", () => polylineService.send("MOUSECLICK"));
stage.on("mousemove", () => polylineService.send("MOUSEMOVE"));
window.addEventListener("keydown", (event) => {
  polylineService.send(event.key);
});

// ===== Boutons Undo / Redo =====
const undoBtn = document.getElementById("undo");
const redoBtn = document.getElementById("redo");

undoBtn?.addEventListener("click", () => undoManager.undo());
redoBtn?.addEventListener("click", () => undoManager.redo());

// (optionnel) activer/désactiver automatiquement
undoManager.bindButtons(undoBtn, redoBtn);
