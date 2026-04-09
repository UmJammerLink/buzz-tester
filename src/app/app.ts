import { DatePipe } from '@angular/common';
import { ChangeDetectorRef, Component, NgZone, inject } from '@angular/core';

interface WebHidDeviceLike {
  productName?: string;
}

interface WebHidApiLike {
  requestDevice(options: { filters: Array<Record<string, unknown>> }): Promise<WebHidDeviceLike[]>;
}

@Component({
  selector: 'app-root',
  imports: [DatePipe],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly title = 'Selector de conexión BUZZ';

  protected readonly isWebHidSupported = this.hidApi !== null;
  protected selectedReceiverName = 'Ninguno';
  protected isReceiverSelected = false;
  protected selectedAt: Date | null = null;
  protected unselectedAt: Date | null = null;
  protected errorMessage = '';
  protected actionMessage = '';
  protected actionAt: Date | null = null;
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
    this.errorMessage = '';
    this.isReceiverSelected = false;
    this.selectedReceiverName = 'Ninguno';
    this.unselectedAt = new Date();
    this.actionAt = this.unselectedAt;
    this.actionMessage =
      'Receptor BUZZ desconectado desde la app. El interfaz de conexión de mandos permanece visible.';
    this.cdr.detectChanges();
  }

  private get hidApi(): WebHidApiLike | null {
    if (typeof navigator === 'undefined') {
      return null;
    }

    const navWithHid = navigator as Navigator & { hid?: WebHidApiLike };
    return navWithHid.hid ?? null;
  }
}
