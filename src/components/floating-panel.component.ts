import { Component, OnInit, OnDestroy, ViewChild, ChangeDetectorRef, NgZone, HostListener, ViewChildren, QueryList } from '@angular/core'
import { DomSanitizer, SafeUrl } from '@angular/platform-browser'
import { Subscription } from 'rxjs'
import { AppService, ConfigService } from 'tabby-core'
import { BaseChartDirective } from 'ng2-charts'
import { ChartConfiguration, ChartData, ChartType } from 'chart.js'
import { StatsService } from '../services/stats.service'
import { CustomMetric, evaluateColor, formatFontAwesomeIcon, getSvgPresetPath, isUrlOrDataUri, isFaIcon, isStale, prefersReducedMotion, tempColor, usageColor, DEFAULT_METRIC_ICONS } from '../config'
import { formatMiB } from '../gpu'

@Component({
    selector: 'server-stats-floating-panel',
    template: `
        <div class="stats-container" 
             *ngIf="visible"
             (mousedown)="startDrag($event)"
             [style.top.px]="pos.y" 
             [style.left.px]="pos.x" 
             [class.stale]="stale"
             [title]="freshnessText"
             [style.background]="styleConfig.background"
             [style.flex-direction]="styleConfig.layout === 'vertical' ? 'column' : 'row'">
            
            <!-- CPU -->
            <div class="chart-wrapper" 
                 *ngIf="defaultMetrics.cpu"
                 [style.width.px]="styleConfig.size" 
                 [style.height.px]="styleConfig.size">
                <div class="chart-label">
                    <i *ngIf="showDefaultIcons" [class]="getIconClass(defaultIcons.cpu)" style="margin-right: 3px;"></i>
                    <span>{{ 'CPU' | translate }}</span>
                </div>
                <canvas baseChart [data]="cpuData" [options]="chartOptions" [type]="doughnutChartType"></canvas>
                <div class="chart-value">{{currentStats.cpu | number:'1.0-0'}}%</div>
            </div>

            <!-- 内存 -->
            <div class="chart-wrapper" 
                 *ngIf="defaultMetrics.ram"
                 [style.width.px]="styleConfig.size" 
                 [style.height.px]="styleConfig.size">
                <div class="chart-label">
                    <i *ngIf="showDefaultIcons" [class]="getIconClass(defaultIcons.ram)" style="margin-right: 3px;"></i>
                    <span>{{ 'RAM' | translate }}</span>
                </div>
                <canvas baseChart [data]="memData" [options]="chartOptions" [type]="doughnutChartType"></canvas>
                <div class="chart-value">{{currentStats.mem | number:'1.0-0'}}%</div>
            </div>

            <!-- GPU -->
            <div class="chart-wrapper" 
                 *ngIf="showGpu"
                 [title]="gpuTooltip"
                 [style.width.px]="styleConfig.size" 
                 [style.height.px]="styleConfig.size">
                <div class="chart-label">
                    <i *ngIf="showDefaultIcons" [class]="getIconClass(defaultIcons.gpu)" style="margin-right: 3px;"></i>
                    <span>{{ 'GPU' | translate }}</span>
                    <span class="badge-count" *ngIf="currentStats.gpu.count > 1">×{{ currentStats.gpu.count }}</span>
                </div>
                <canvas baseChart [data]="gpuData" [options]="chartOptions" [type]="doughnutChartType"></canvas>
                <div class="chart-value">{{ currentStats.gpu.util | number:'1.0-0' }}%</div>
                <div class="chart-sub" *ngIf="currentStats.gpu.memTotal > 0">
                    {{ mib(currentStats.gpu.memUsed) }}/{{ mib(currentStats.gpu.memTotal) }}<ng-container *ngIf="currentStats.gpu.temp > 0"> · <span [style.color]="heatColor(currentStats.gpu.temp)">{{ currentStats.gpu.temp | number:'1.0-0' }}°</span></ng-container>
                </div>
            </div>

            <!-- 磁盘 -->
            <div class="chart-wrapper" 
                 *ngIf="defaultMetrics.disk"
                 [style.width.px]="styleConfig.size" 
                 [style.height.px]="styleConfig.size">
                <div class="chart-label">
                    <i *ngIf="showDefaultIcons" [class]="getIconClass(defaultIcons.disk)" style="margin-right: 3px;"></i>
                    <span>{{ 'DISK' | translate }}</span>
                </div>
                <canvas baseChart [data]="diskData" [options]="chartOptions" [type]="doughnutChartType" *ngIf="currentStats.disk > 0"></canvas>
                <div class="chart-value" [class.text-muted]="!currentStats.disk">
                    {{ currentStats.disk > 0 ? (currentStats.disk | number:'1.0-0') + '%' : '-' }}
                </div>
            </div>

            <!-- 自定义指标 -->
            <ng-container *ngFor="let metric of customMetrics; let i = index">
                <div class="chart-wrapper" 
                     [style.width.px]="styleConfig.size" 
                     [style.height.px]="styleConfig.size">
                    <div class="chart-label">
                        <ng-container *ngIf="metric.icon">
                            <svg *ngIf="getSvgPath(metric.icon)" 
                                 class="metric-icon"
                                 viewBox="0 0 24 24" 
                                 fill="currentColor"
                                 aria-hidden="true">
                                <path [attr.d]="getSvgPath(metric.icon)"></path>
                            </svg>
                            <img *ngIf="isUrl(metric.icon)" 
                                 class="metric-icon"
                                 [src]="getSafeIconUrl(metric.icon)" 
                                 alt="" />
                            <i *ngIf="isFa(metric.icon)" 
                               [class]="getIconClass(metric.icon) + (metric.label ? ' metric-icon-fa me-1' : ' metric-icon-fa')"></i>
                        </ng-container>
                        <span *ngIf="metric.label">{{ metric.label }}</span>
                    </div>
                    
                    <ng-container *ngIf="metric.type === 'progress'">
                         <canvas baseChart [data]="customChartsData[i]" [options]="chartOptions" [type]="doughnutChartType"></canvas>
                         <div class="chart-value">{{ getCustomValue(i) }}<span class="unit" *ngIf="getMetricSuffix(metric)">{{ getMetricSuffix(metric) }}</span></div>
                    </ng-container>

                    <ng-container *ngIf="metric.type === 'text'">
                         <div class="text-value-container" [style.color]="getCustomMetricColor(metric, i)">
                            {{ getCustomValue(i) }}<span class="unit" *ngIf="getMetricSuffix(metric)">{{ getMetricSuffix(metric) }}</span>
                         </div>
                    </ng-container>
                </div>
            </ng-container>

            <!-- 网络流量 -->
            <div class="chart-wrapper" 
                 *ngIf="defaultMetrics.net"
                 [style.width.px]="styleConfig.size" 
                 [style.height.px]="styleConfig.size">
                <div class="chart-label">
                    <i *ngIf="showDefaultIcons" [class]="getIconClass(defaultIcons.net)" style="margin-right: 3px;"></i>
                    <span>{{ 'NET' | translate }}</span>
                </div>
                <div class="net-container">
                    <div class="net-row download">
                         <span>↓</span> {{ formatSpeed(currentStats.netRx) }}
                    </div>
                    <div class="net-row upload">
                         <span>↑</span> {{ formatSpeed(currentStats.netTx) }}
                    </div>
                </div>
            </div>
        </div>
    `,
    styles: [`
        :host { display: block; position: absolute; z-index: 99999; }
        .stats-container {
            position: fixed;
            top: 100px; 
            right: 20px; 
            z-index: 10000; 
            backdrop-filter: blur(12px);
            padding: 0px 10px 0px 10px;
            display: flex; 
            gap: 15px;
            border-radius: 8px;
            border: 1px solid rgba(255,255,255,0.2);
            box-shadow: 0 10px 30px rgba(0,0,0,0.5);
            min-width: 100px;
            color: white;
            cursor: move;
            user-select: none;
            font-variant-numeric: tabular-nums;
            transition: opacity 0.3s ease, box-shadow 0.2s ease;
        }
        .stats-container:hover { box-shadow: 0 12px 36px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.08); }
        .stats-container.stale { opacity: 0.55; }
        .chart-sub { position: absolute; bottom: 4cqw; left: 0; right: 0; text-align: center; font-size: 10cqw; font-family: monospace; color: rgba(255,255,255,0.6); pointer-events: none; white-space: nowrap; }
        .badge-count { font-size: 0.8em; opacity: 0.75; }
        @media (prefers-reduced-motion: reduce) { .stats-container { transition: none; } }
        .chart-wrapper { position: relative; display: flex; flex-direction: column; align-items: center; container-type: inline-size; }
        
        .chart-label { font-size: 12cqw; font-weight: bold; margin-bottom: 2cqw; color: #aaa; pointer-events: none; margin-top: 5cqw; display: inline-flex; align-items: center; justify-content: center; gap: 3px; }
        .chart-label .metric-icon {
            width: 14px !important;
            height: 14px !important;
            max-width: 14px;
            max-height: 14px;
            flex: 0 0 14px;
            display: block;
            object-fit: contain;
            overflow: hidden;
        }
        .chart-label .metric-icon-fa { font-size: inherit; line-height: 1; }
        .chart-value { position: absolute; top: calc(50% + 10cqw); left: 50%; transform: translate(-50%, -50%); font-size: 25cqw; font-family: monospace; pointer-events: none; color: #fff; font-weight: bold; text-shadow: 0 1px 2px black; }
        
        .net-container { 
            height: 100%; width: 100%; 
            display: flex; flex-direction: column; justify-content: center; align-items: center; 
            font-family: monospace; font-weight: bold;
        }
        .net-row { font-size: 13cqw; white-space: nowrap; }
        .net-row span { display: inline-block; width: 8cqw; }
        .download { color: #2ecc71; margin-bottom: 2cqw; }
        .upload { color: #e74c3c; }
        
        .text-value-container {
            position: absolute;
            top: calc(50% + 5cqw); left: 50%;
            transform: translate(-50%, -50%);
            font-size: 20cqw;
            font-family: monospace;
            font-weight: bold;
            text-align: center;
            width: 100%;
            text-shadow: 0 1px 2px black;
        }
        .unit { font-size: 0.5em; margin-left: 2px; opacity: 0.8; }
        
        canvas { max-width: calc(100% - 32cqw); max-height: calc(100% - 32cqw); pointer-events: none; }
    `]
})
export class ServerStatsFloatingPanelComponent implements OnInit, OnDestroy {
    @ViewChildren(BaseChartDirective) charts: QueryList<BaseChartDirective> | undefined
    visible = false
    currentStats: any = { cpu: 0, mem: 0, disk: 0, netRx: 0, netTx: 0, custom: [] }
    
    customMetrics: CustomMetric[] = []
    customChartsData: ChartData<'doughnut'>[] = []

    private isDragging = false
    private dragOffset = { x: 0, y: 0 }
    private dragDimensions = { width: 0, height: 0 }
    public pos = { x: null as number | null, y: null as number | null }
    public styleConfig = { background: 'rgba(20, 20, 20, 0.90)', size: 100, layout: 'vertical' }
    private timerId: any = null
    private tabSubscription: Subscription | null = null
    public doughnutChartType: ChartType = 'doughnut'
    public chartOptions: ChartConfiguration<'doughnut'>['options'] = {
        responsive: true, maintainAspectRatio: false, cutout: '75%', 
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
        animation: prefersReducedMotion() ? false : { duration: 450, easing: 'easeOutCubic' },
        events: [] 
    }
    public cpuData = this.createChartData('#e74c3c')
    public memData = this.createChartData('#f1c40f')
    public diskData = this.createChartData('#3498db')
    public gpuData = this.createChartData('#22c55e')

    constructor(
        private statsService: StatsService,
        private config: ConfigService,
        private app: AppService,
        private cdr: ChangeDetectorRef,
        private zone: NgZone,
        private sanitizer: DomSanitizer
    ) {
        (window as any).serverStatsFloating = this;
    }

    readonly defaultIcons = DEFAULT_METRIC_ICONS;

    get defaultMetrics() {
        return this.config?.store?.plugin?.serverStats?.defaultMetrics || { cpu: true, ram: true, disk: true, net: true };
    }

    get showDefaultIcons(): boolean {
        return this.config?.store?.plugin?.serverStats?.showDefaultIcons !== false;
    }

    get showGpu(): boolean {
        return this.defaultMetrics.gpu !== false && this.currentStats?.gpu?.count > 0;
    }

    get gpuTooltip(): string {
        const g = this.currentStats.gpu;
        const parts = [`${Math.round(g.util)}% util`];
        if (g.memTotal > 0) parts.push(`VRAM ${formatMiB(g.memUsed)} / ${formatMiB(g.memTotal)}`);
        if (g.temp > 0) parts.push(`${Math.round(g.temp)}°C`);
        return `${g.name || 'GPU'}${g.count > 1 ? ` ×${g.count}` : ''}\n${parts.join(' · ')}`;
    }

    get stale(): boolean {
        return isStale(this.currentStats?.updatedAt, Math.max(1, this.config?.store?.plugin?.serverStats?.defaultInterval || 3));
    }

    get freshnessText(): string {
        const at = this.currentStats?.updatedAt;
        if (!at) return '';
        const ago = Math.max(0, Math.round((Date.now() - at) / 1000));
        return `${this.stale ? 'Stale' : 'Live'} · updated ${ago}s ago`;
    }

    heatColor(celsius: number): string { return tempColor(celsius) }
    mib(value: number): string { return formatMiB(value) }

    private setDoughnut(chart: ChartData<'doughnut'>, pct: number): ChartData<'doughnut'> {
        const v = Math.min(100, Math.max(0, pct || 0));
        chart.datasets[0].data = [v, 100 - v];
        chart.datasets[0].backgroundColor = [usageColor(v), 'rgba(255,255,255,0.1)'];
        return { ...chart };
    }

    private createChartData(color: string): ChartData<'doughnut'> {
        return {
            labels: ['Used', 'Free'],
            datasets: [{ data: [0, 100], backgroundColor: [color, 'rgba(255,255,255,0.1)'], borderWidth: 0 }]
        }
    }

    private subscriptions: Subscription[] = []

    ngOnInit() {
        this.loadConfig();
        this.subscriptions.push(this.config.ready$.subscribe(() => {
            this.loadConfig();
            setTimeout(() => this.checkAndFetch(), 100);
        }));
        this.subscriptions.push(this.config.changed$.subscribe(() => this.loadConfig()));

        this.subscriptions.push(this.statsService.statsUpdated$.subscribe(event => {
            let activeTab: any = this.app.activeTab;
            if (activeTab && activeTab['focusedTab']) activeTab = activeTab['focusedTab'];
            const session = activeTab ? activeTab['session'] : null;
            if (session && this.statsService.getServerKey(session) === event.serverKey) {
                this.visible = true;
                this.updateCharts(event.stats);
                this.cdr.detectChanges();
            }
        }));

        if ((this.app as any).activeTabChange) {
            this.tabSubscription = (this.app as any).activeTabChange.subscribe(() => {
                this.checkAndFetch();
            });
        }

        setTimeout(() => this.checkAndFetch(), 100);

        this.zone.runOutsideAngular(() => {
            this.timerId = window.setInterval(() => {
                this.zone.run(() => {
                    this.checkAndFetch()
                })
            }, 1000)
        })
    }

    loadConfig() {
        const conf = this.config?.store?.plugin?.serverStats || {};
        if (conf.location) {
            this.pos = { x: conf.location.x, y: conf.location.y };
        } else {
            this.pos = { x: null, y: null };
        }
        if (conf.style) {
            this.styleConfig = { ...this.styleConfig, ...conf.style };
        }

        // 加载自定义指标
        this.customMetrics = conf.customMetrics || [];
        this.customChartsData = this.customMetrics.map(m => 
            this.createChartData(m.color || '#00ff00')
        );

        setTimeout(() => this.adjustPositionToViewport(), 100);
        this.cdr.detectChanges();
    }

    formatSpeed(bytes: number): string {
        if (bytes === 0) return '0 B/s';
        const k = 1024;
        const sizes = ['B/s', 'K/s', 'M/s', 'G/s'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
    }

    startDrag(event: MouseEvent) {
        if (event.button !== 0) return; 
        this.isDragging = true;
        const target = event.currentTarget as HTMLElement;
        const rect = target.getBoundingClientRect();
        this.dragDimensions.width = rect.width;
        this.dragDimensions.height = rect.height;
        this.dragOffset.x = event.clientX - rect.left;
        this.dragOffset.y = event.clientY - rect.top;
        event.preventDefault(); 
    }

    @HostListener('document:mousemove', ['$event'])
    onMouseMove(event: MouseEvent) {
        if (!this.isDragging) return;
        let newX = event.clientX - this.dragOffset.x;
        let newY = event.clientY - this.dragOffset.y;
        const maxX = window.innerWidth - this.dragDimensions.width;
        const maxY = window.innerHeight - this.dragDimensions.height;
        this.pos.x = Math.min(Math.max(0, newX), maxX);
        this.pos.y = Math.min(Math.max(0, newY), maxY);
    }

    @HostListener('document:mouseup')
    onMouseUp() {
        if (this.isDragging) {
            this.isDragging = false;
            this.adjustPositionToViewport();
            if (!this.config.store.plugin.serverStats) {
                this.config.store.plugin.serverStats = {};
            }
            if (!this.config.store.plugin.serverStats.location) {
                this.config.store.plugin.serverStats.location = {};
            }
            this.config.store.plugin.serverStats.location.x = this.pos.x;
            this.config.store.plugin.serverStats.location.y = this.pos.y;
            this.config.save();
        }
    }

    private adjustPositionToViewport() {
        if (this.pos.x === null || this.pos.y === null) return
        const rect = (this as any)._elementRef?.nativeElement?.getBoundingClientRect
            ? (this as any)._elementRef.nativeElement.getBoundingClientRect()
            : { width: this.styleConfig.size * 4 + 60, height: this.styleConfig.size }
        const padding = 10
        const maxX = window.innerWidth - rect.width - padding
        const maxY = window.innerHeight - rect.height - padding
        let x = this.pos.x
        let y = this.pos.y
        if (x < padding) x = padding
        if (x > maxX) x = maxX
        if (y < padding) y = padding
        if (y > maxY) y = maxY
        if (x !== this.pos.x || y !== this.pos.y) {
            this.pos.x = x
            this.pos.y = y
            this.cdr.detectChanges()
        }
    }

    @HostListener('window:resize')
    onWindowResize() {
        this.adjustPositionToViewport();
    }

    forceUpdate() { this.checkAndFetch() }

    async checkAndFetch() {
        const isEnabled = this.config?.store?.plugin?.serverStats?.enabled;
        const displayMode = this.config?.store?.plugin?.serverStats?.displayMode || 'bottomBar';
        if (displayMode !== 'floatingPanel') {
            if (this.visible) {
                this.visible = false;
                this.cdr.detectChanges();
            }
            return;
        }
        let activeTab: any = this.app.activeTab
        if (!isEnabled || !activeTab) {
            if (this.visible) {
                this.visible = false;
                this.cdr.detectChanges();
            }
            return;
        }
        if (activeTab['focusedTab']) {
            activeTab = activeTab['focusedTab'];
        }
        if (activeTab['frontendIsReady'] === false || !activeTab['frontend']) {
            return;
        }
        const session = activeTab['session'];
        if (session && session.open !== false && this.statsService.isPlatformSupport(session)) {
            try {
                const data = await this.statsService.fetchStats(session)
                if (data) {
                    this.visible = true; 
                    this.updateCharts(data);
                    this.cdr.detectChanges();
                    return;
                }
            } catch (e) {}
        }
        if (this.visible) {
            this.visible = false;
            this.cdr.detectChanges();
        }
    }

    getCustomValue(index: number): string {
        const metric = this.customMetrics[index];
        if (!metric) return '-';
        if (this.currentStats?.custom) {
            const found = this.currentStats.custom.find((c: any) => c.id === metric.id);
            if (found && found.value !== undefined && found.value !== null && found.value !== '-') {
                return found.value;
            }
        }
        let activeTab: any = this.app.activeTab;
        if (activeTab && activeTab['focusedTab']) activeTab = activeTab['focusedTab'];
        const session = activeTab ? activeTab['session'] : null;
        if (session) {
            const cached = this.statsService.getCachedStats(session);
            if (cached?.custom) {
                const found = cached.custom.find((c: any) => c.id === metric.id);
                if (found && found.value !== undefined && found.value !== null && found.value !== '-') {
                    return found.value;
                }
            }
        }
        if (this.currentStats?.custom) {
            const found = this.currentStats.custom.find((c: any) => c.id === metric.id);
            if (found && found.value !== undefined && found.value !== null) {
                return found.value;
            }
        }
        return '-';
    }

    getCustomMetricColor(metric: CustomMetric, index: number): string {
        const val = this.getCustomValue(index);
        if (!val || val === '-') {
            return 'rgba(255, 255, 255, 0.4)';
        }
        if (val && typeof val === 'string' && val.startsWith('Err:')) {
            return '#e74c3c';
        }
        return evaluateColor(val, metric.colorRules, metric.color || '#00ff00');
    }

    getIconClass(icon?: string): string {
        return formatFontAwesomeIcon(icon);
    }

    getSvgPath(icon?: string): string | null {
        return getSvgPresetPath(icon);
    }

    isUrl(icon?: string): boolean {
        return isUrlOrDataUri(icon);
    }

    isFa(icon?: string): boolean {
        return isFaIcon(icon);
    }

    getSafeIconUrl(icon?: string): SafeUrl | string {
        if (!icon) return '';
        if (icon.startsWith('data:image/')) {
            return this.sanitizer.bypassSecurityTrustUrl(icon);
        }
        return icon;
    }

    getMetricSuffix(metric: CustomMetric): string {
        if (metric.suffix !== undefined && metric.suffix !== null && metric.suffix.trim() !== '') {
            const s = metric.suffix.trim();
            return s.startsWith('%') ? s : ' ' + s;
        }
        return metric.type === 'progress' ? '%' : '';
    }

    updateCharts(stats: any) {
        this.currentStats = stats
        
        // 更新基础图表
        this.cpuData = this.setDoughnut(this.cpuData, stats.cpu)
        this.memData = this.setDoughnut(this.memData, stats.mem)
        this.diskData = this.setDoughnut(this.diskData, stats.disk)
        this.gpuData = this.setDoughnut(this.gpuData, stats.gpu?.util)

        // 更新自定义图表
        if (stats.custom && Array.isArray(stats.custom)) {
            stats.custom.forEach((item: any) => {
                const index = this.customMetrics.findIndex(m => m.id === item.id);
                if (index !== -1) {
                    const metric = this.customMetrics[index];
                    if (metric && metric.type === 'progress' && this.customChartsData[index]) {
                        const val = parseFloat(item.value) || 0;
                        const max = metric.maxValue || 100;
                        const remain = Math.max(0, max - val);
                        const color = this.getCustomMetricColor(metric, index);
                        this.customChartsData[index].datasets[0].data = [val, remain];
                        this.customChartsData[index].datasets[0].backgroundColor = [color, 'rgba(255,255,255,0.1)'];
                        this.customChartsData[index] = { ...this.customChartsData[index] };
                    }
                }
            });
        }
        
        // 通知所有图表组件更新
        if (this.charts) {
            this.charts.forEach(c => c.update());
        }
    }

    ngOnDestroy() {
        if (this.timerId) clearInterval(this.timerId)
        if (this.tabSubscription) this.tabSubscription.unsubscribe()
        this.subscriptions.forEach(sub => sub.unsubscribe())
    }
}