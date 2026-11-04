import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { InstallPromptComponent } from './shared/install-prompt/install-prompt.component';
import { UpdateBannerComponent } from './shared/update-banner/update-banner.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, InstallPromptComponent, UpdateBannerComponent],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {}
