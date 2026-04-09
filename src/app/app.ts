import { DatePipe } from '@angular/common';
import { ChangeDetectorRef, Component, NgZone, inject } from '@angular/core';

interface WebHidDeviceLike {
  productName?: string;
}

interface WebHidApiLike {
  requestDevice(options: { filters: Array<Record<string, unknown>> }): Promise<WebHidDeviceLike[]>;
}

interface ButtonView {
  index: number;
  label: string;
  pressed: boolean;
  value: number;
}

interface ControllerView {
  index: number;
  displayIndex: number;
  id: string;
  connected: boolean;
  mapping: string;
  axesCount: number;
  buttons: ButtonView[];
  hasPressedButtons: boolean;
  isLikelyBuzz: boolean;
}

@Component({
  selector: 'app-root',
  imports: [DatePipe],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly title = 'Selector de conexión BUZZ';
  protected readonly buzzButtonLabels = ['Rojo', 'Azul', 'Naranja', 'Verde', 'Amarillo'];
  protected readonly buzzDisplayToPhysicalIndex = [0, 4, 3, 2, 1];

  protected readonly isWebHidSupported = this.hidApi !== null;
  protected selectedReceiverName = 'Ninguno';
  protected isReceiverSelected = false;
  protected selectedAt: Date | null = null;
  protected unselectedAt: Date | null = null;
  protected errorMessage = '';
  protected actionMessage = '';
  protected actionAt: Date | null = null;
  protected controllers: ControllerView[] = [];
  protected selectedControllerIndex: number | null = null;
  protected lastControllersUpdateAt: Date | null = null;

  private pollId: number | null = null;
  private controllerHadPressedButtons = new Map<number, boolean>();
  private buzzSlotWasActive = new Map<number, boolean>();
  private controllerActivationOrder = new Map<number, number>();
  private activationCounter = 0;
  private readonly ngZone = inject(NgZone);
  private readonly cdr = inject(ChangeDetectorRef);

  protected get isConnectionUiVisible(): boolean {
    return this.isWebHidSupported;
  }

  protected async selectReceiver(): Promise<void> {
    this.ngZone.run(() => {
      this.errorMessage = '';
    });

    const hidApi = this.hidApi;
    if (!hidApi) {
      this.errorMessage = 'WebHID no está disponible en este navegador.';
      return;
    }

    try {
      const devices = await hidApi.requestDevice({ filters: [] });
      const [device] = devices;

      if (!device) {
        this.ngZone.run(() => {
          this.errorMessage = 'No se seleccionó ningún receptor en el interfaz del navegador.';
          this.cdr.detectChanges();
        });
        return;
      }

      this.ngZone.run(() => {
        this.selectedReceiverName = device.productName || 'Receptor HID sin nombre';
        this.isReceiverSelected = true;
        this.selectedAt = new Date();
        this.unselectedAt = null;
        this.actionMessage = '';
        this.actionAt = null;
        this.errorMessage = '';
        this.refreshControllers();
        this.startControllersPolling();
        this.cdr.detectChanges();
      });
    } catch (error) {
      this.ngZone.run(() => {
        this.errorMessage = error instanceof Error ? error.message : 'No se pudo seleccionar el receptor.';
        this.cdr.detectChanges();
      });
    }
  }

  protected unselectReceiver(): void {
    this.stopControllersPolling();
    this.errorMessage = '';
    this.isReceiverSelected = false;
    this.selectedReceiverName = 'Ninguno';
    this.controllers = [];
    this.selectedControllerIndex = null;
    this.controllerHadPressedButtons.clear();
    this.buzzSlotWasActive.clear();
    this.controllerActivationOrder.clear();
    this.activationCounter = 0;
    this.lastControllersUpdateAt = null;
    this.unselectedAt = new Date();
    this.actionAt = this.unselectedAt;
    this.actionMessage =
      'Receptor BUZZ desconectado desde la app. El interfaz de conexión de mandos permanece visible.';
    this.cdr.detectChanges();
  }

  protected activeButtons(controller: ControllerView): number {
    return controller.buttons.filter((button) => button.pressed).length;
  }

  protected isButtonPressed(controller: ControllerView, index: number): boolean {
    return controller.buttons[index]?.pressed ?? false;
  }

  protected buttonValue(controller: ControllerView, index: number): number {
    return controller.buttons[index]?.value ?? 0;
  }

  protected get selectedController(): ControllerView | null {
    if (this.selectedControllerIndex === null) {
      return null;
    }

    return this.controllers.find((controller) => controller.index === this.selectedControllerIndex) ?? null;
  }

  protected selectController(index: number): void {
    this.selectedControllerIndex = index;
  }

  private refreshControllers(): void {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      this.controllers = [];
      this.lastControllersUpdateAt = new Date();
      return;
    }

    const gamepads = navigator.getGamepads();
    const nextControllers: ControllerView[] = [];

    for (const gamepad of gamepads) {
      if (!gamepad) {
        continue;
      }

      const isLikelyBuzz = /buzz|buzzer|namtai|wbuzz|wireless controller/i.test(gamepad.id);
      const buttonsPerController = this.buzzButtonLabels.length;
      const supportsMultiBuzzSlots = isLikelyBuzz && gamepad.buttons.length >= buttonsPerController * 2;
      const slotsCount = supportsMultiBuzzSlots
        ? Math.max(1, Math.floor(gamepad.buttons.length / buttonsPerController))
        : 1;

      const slotControllers: ControllerView[] = [];

      for (let slot = 0; slot < slotsCount; slot++) {
        const baseOffset = slot * buttonsPerController;
        const controllerIndex = supportsMultiBuzzSlots ? gamepad.index * 100 + slot : gamepad.index;

        const buttons: ButtonView[] = this.buzzButtonLabels.map((label, displayIndex) => {
          const physicalIndexInSlot = this.buzzDisplayToPhysicalIndex[displayIndex] ?? displayIndex;
          const sourceButton = gamepad.buttons[baseOffset + physicalIndexInSlot];

          return {
            index: displayIndex,
            label,
            pressed: sourceButton ? sourceButton.pressed || sourceButton.value > 0.05 : false,
            value: sourceButton?.value ?? 0,
          };
        });

        const hasPressedButtons = buttons.some((button) => button.pressed);
        if (hasPressedButtons) {
          this.buzzSlotWasActive.set(controllerIndex, true);
        }

        slotControllers.push({
          index: controllerIndex,
          displayIndex: supportsMultiBuzzSlots ? slot : gamepad.index,
          id: supportsMultiBuzzSlots
            ? `${gamepad.id || 'Sin identificación'} · Mando BUZZ ${slot + 1}`
            : gamepad.id || 'Sin identificación',
          connected: gamepad.connected,
          mapping: gamepad.mapping || 'n/a',
          axesCount: gamepad.axes.length,
          buttons,
          hasPressedButtons,
          isLikelyBuzz,
        });
      }

      if (supportsMultiBuzzSlots) {
        const activeSlotControllers = slotControllers.filter(
          (controller) => this.buzzSlotWasActive.get(controller.index) === true,
        );

        if (activeSlotControllers.length > 0) {
          nextControllers.push(...activeSlotControllers);
        } else {
          nextControllers.push(slotControllers[0]);
        }
      } else {
        nextControllers.push(slotControllers[0]);
      }
    }

    for (const controller of nextControllers) {
      if (controller.hasPressedButtons && !this.controllerActivationOrder.has(controller.index)) {
        this.controllerActivationOrder.set(controller.index, this.activationCounter);
        this.activationCounter += 1;
      }
    }

    nextControllers.sort((a, b) => {
      const orderA = this.controllerActivationOrder.get(a.index) ?? Number.POSITIVE_INFINITY;
      const orderB = this.controllerActivationOrder.get(b.index) ?? Number.POSITIVE_INFINITY;

      if (orderA !== orderB) {
        return orderA - orderB;
      }

      return a.displayIndex - b.displayIndex;
    });

    const newlyActiveController = nextControllers.find((controller) => {
      const hadPressedButtonsBefore = this.controllerHadPressedButtons.get(controller.index) ?? false;
      return controller.hasPressedButtons && !hadPressedButtonsBefore;
    });

    this.controllerHadPressedButtons = new Map(
      nextControllers.map((controller) => [controller.index, controller.hasPressedButtons]),
    );

    if (newlyActiveController) {
      this.selectedControllerIndex = newlyActiveController.index;
    } else {
      const selectedControllerStillExists = nextControllers.some(
        (controller) => controller.index === this.selectedControllerIndex,
      );

      if (!selectedControllerStillExists) {
        this.selectedControllerIndex = nextControllers[0]?.index ?? null;
      }
    }

    this.controllers = nextControllers;
    this.lastControllersUpdateAt = new Date();
  }

  private startControllersPolling(): void {
    this.stopControllersPolling();
    this.pollId = window.setInterval(() => {
      this.ngZone.run(() => {
        this.refreshControllers();
        this.cdr.detectChanges();
      });
    }, 120);
  }

  private stopControllersPolling(): void {
    if (this.pollId !== null) {
      window.clearInterval(this.pollId);
      this.pollId = null;
    }
  }

  private get hidApi(): WebHidApiLike | null {
    if (typeof navigator === 'undefined') {
      return null;
    }

    const navWithHid = navigator as Navigator & { hid?: WebHidApiLike };
    return navWithHid.hid ?? null;
  }
}
