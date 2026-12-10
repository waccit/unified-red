import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MAT_BUTTON_TOGGLE_DEFAULT_OPTIONS } from '@angular/material/button-toggle';
import { MatSidenav } from '@angular/material/sidenav';
import { Component, Inject, ViewChild, ElementRef, OnInit } from '@angular/core';
import { FormGroup, FormBuilder, FormControl, Validators } from '@angular/forms';
import { CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { MomentDateAdapter, MAT_MOMENT_DATE_ADAPTER_OPTIONS } from '@angular/material-moment-adapter';
import { DateAdapter, MAT_DATE_FORMATS, MAT_DATE_LOCALE } from '@angular/material/core';
import * as moment from 'moment';
import { take } from 'rxjs/operators';
import { NgbTimeStruct } from '@ng-bootstrap/ng-bootstrap';
import { HolidayValidator } from './schedule.validators';

export const UR_SCHEDULE_DATE_FORMATS = {
    parse: {
        dateInput: 'MM/DD',
    },
    display: {
        dateInput: 'MM/DD',
        monthYearLabel: 'MMM YYYY',
        dateA11yLabel: 'LL',
        monthYearA11yLabel: 'MMMM YYYY',
    },
};

@Component({

    standalone: false,

    selector: 'app-ur-schedule-form-dialog',
    templateUrl: './ur-schedule-form-dialog.component.html',
    styleUrls: ['./ur-schedule-form-dialog.component.sass'],
    providers: [
        {
            provide: DateAdapter,
            useClass: MomentDateAdapter,
            deps: [MAT_DATE_LOCALE, MAT_MOMENT_DATE_ADAPTER_OPTIONS],
        },
        { provide: MAT_DATE_FORMATS, useValue: UR_SCHEDULE_DATE_FORMATS },
        {
            // Material's button toggles render a checkmark for the selected state,
            // which eats horizontal space and shoves the label off-centre. These
            // pickers are narrow (single letters / 3-letter months) and rely on the
            // fill colour to show selection, so the indicator is redundant here.
            // Scoped to this dialog so the toggles in alarm-console and
            // right-sidebar keep their default appearance.
            provide: MAT_BUTTON_TOGGLE_DEFAULT_OPTIONS,
            useValue: { hideSingleSelectionIndicator: true, hideMultipleSelectionIndicator: true },
        },
    ],
})
export class UrScheduleFormDialogComponent implements OnInit {
    @ViewChild('closeBtn') closeBtn: ElementRef<HTMLButtonElement> | undefined;
    @ViewChild('sidenav') eventPane: MatSidenav | undefined;
    title: string;
    form: FormGroup;
    data: any; // { start, end, values, type }
    oldHoliday = '';

    // select field options
    dates = [...Array(31).keys()].map((i) => (i + 1).toString());
    weekdays = [
        { value: '0', text: 'Sunday', short: 'Su' },
        { value: '1', text: 'Monday', short: 'M' },
        { value: '2', text: 'Tuesday', short: 'Tu' },
        { value: '3', text: 'Wednesday', short: 'W' },
        { value: '4', text: 'Thursday', short: 'Th' },
        { value: '5', text: 'Friday', short: 'F' },
        { value: '6', text: 'Saturday', short: 'Sa' },
    ];
    nth = [
        { value: '1', text: '1st' },
        { value: '2', text: '2nd' },
        { value: '3', text: '3rd' },
        { value: '4', text: '4th' },
        { value: '5', text: '5th' },
        { value: 'L', text: 'Last' },
    ];
    months = [
        { value: '1', text: 'Jan' },
        { value: '2', text: 'Feb' },
        { value: '3', text: 'Mar' },
        { value: '4', text: 'Apr' },
        { value: '5', text: 'May' },
        { value: '6', text: 'Jun' },
        { value: '7', text: 'Jul' },
        { value: '8', text: 'Aug' },
        { value: '9', text: 'Sep' },
        { value: '10', text: 'Oct' },
        { value: '11', text: 'Nov' },
        { value: '12', text: 'Dec' },
    ];

    mode = new FormControl('side');
    eventForm: FormGroup;
    isNewEvent = false;
    dialogTitle: string;
    action: string;
    events = [];
    // Time input focused by the current mousedown; its text is selected on the
    // matching click so the user can type straight over the hour/minute.
    timeInputPendingSelect: HTMLInputElement | null = null;

    constructor(
        public dialogRef: MatDialogRef<UrScheduleFormDialogComponent>,
        @Inject(MAT_DIALOG_DATA) public dialogData: any,
        private formBuilder: FormBuilder
    ) {
        this.action = dialogData.action;
        this.data = dialogData.data;
        this.title = this.action === 'add' ? 'New Schedule' : 'Edit Schedule';
        if (this.data.events?.length) {
            const r = {
                repeat: null,
                weekly: { weekday: null },
                month: { type: null, date: null, weekdayOccurrence: null, weekday: null },
                year: { type: null, month: null, date: null, weekdayOccurrence: null, weekday: null },
            };
            this.oldHoliday = this.data.events[0]._pattern || '';
            if (this.oldHoliday) {
                const [sec, min, hour, date, month, weekday] = this.oldHoliday.split(' ');
                if (this.isWeeklyPattern(this.oldHoliday)) {
                    r.repeat = 'weekly';
                    r.weekly.weekday = weekday.split(',');
                } else if (this.isMonthlyDatePattern(this.oldHoliday)) {
                    r.repeat = 'monthly';
                    r.month.type = 'date';
                    r.month.date = date.split(',');
                } else if (this.isMonthlyWeekdayPattern(this.oldHoliday)) {
                    r.repeat = 'monthly';
                    r.month.type = 'weekday';
                    if (weekday.includes('#')) {
                        const w = weekday.split('#');
                        if (w.length === 2) {
                            r.month.weekday = w[0];
                            r.month.weekdayOccurrence = w[1];
                        }
                    } else if (weekday.includes('L')) {
                        r.month.weekday = weekday[0];
                        r.month.weekdayOccurrence = 'L';
                    }
                } else if (this.isYearlyDatePattern(this.oldHoliday)) {
                    r.repeat = 'yearly';
                    r.year.type = 'date';
                    r.year.date = date.split(',');
                    r.year.month = month.split(',');
                } else if (this.isYearlyWeekdayPattern(this.oldHoliday)) {
                    r.repeat = 'yearly';
                    r.year.type = 'weekday';
                    r.year.month = month.split(',');
                    if (weekday.includes('#')) {
                        const w = weekday.split('#');
                        if (w.length === 2) {
                            r.year.weekday = w[0];
                            r.year.weekdayOccurrence = w[1];
                        }
                    } else if (weekday.includes('L')) {
                        r.year.weekday = weekday[0];
                        r.year.weekdayOccurrence = 'L';
                    }
                }
            }

            this.form = this.formBuilder.group(
                {
                    type: [this.data.type, Validators.required],
                    weekday: [this.data.events[0].weekday],
                    date: [
                        this.data.events[0].date
                            ? moment(Date.parse(this.data.events[0].date)).year(moment().year())
                            : null,
                    ],
                    repeat: [r.repeat],
                    repeatWeekdays: [r.weekly.weekday],
                    repeatMonthType: [r.month.type],
                    repeatMonthDate: [r.month.date],
                    repeatMonthWeekdayOccurrence: [r.month.weekdayOccurrence],
                    repeatMonthWeekday: [r.month.weekday],
                    repeatYearMonth: [r.year.month],
                    repeatYearType: [r.year.type],
                    repeatYearDate: [r.year.date],
                    repeatYearWeekdayOccurrence: [r.year.weekdayOccurrence],
                    repeatYearWeekday: [r.year.weekday],
                },
                {
                    validator: HolidayValidator(),
                }
            );
            this.events = this.sortChronologically(this.data.events).map((e, i) => {
                e.id = i;
                e.minute = e.minute.toString().padStart(2, '0');
                return e;
            });
        }
        this.eventForm = this.createEventFormGroup(null);
    }

    ngOnInit(): void {
        // Blur close button after dialog open so focus circle doesn't show (focus trap runs first)
        this.dialogRef.afterOpened().pipe(take(1)).subscribe(() => {
            setTimeout(() => this.closeBtn?.nativeElement?.blur(), 100);
        });
    }

    submit(addTo = null) {
        return {
            action: this.action,
            ...this.form.getRawValue(),
            holiday: this.generateHolidayPattern(),
            events: this.events,
            addTo,
        };
    }

    delete() {
        return {
            action: 'delete',
            ...this.form.getRawValue(),
            events: this.events,
        };
    }

    /**
     * Commit an add/edit event pane the user left open. Clicking the dialog's Save
     * without first clicking the pane's own save tick used to discard the event.
     * Only a valid pane is committed; an untouched "Add Event" pane has no value
     * selected and so is invalid and skipped.
     */
    private commitOpenEventPane(): void {
        if (!this.eventPane?.opened || !this.eventForm?.valid) {
            return;
        }
        if (this.isNewEvent) {
            this.events.push(this.buildEvent());
        } else {
            const i = this.events.findIndex((item) => item.id === this.eventForm.value.id);
            if (i > -1) {
                this.events[i] = this.buildEvent();
            }
        }
        this.eventPane.close();
    }

    /** Save the schedule, folding in any outstanding event-pane edit first. */
    save(addTo = null): void {
        this.commitOpenEventPane();
        this.confirm();
        this.dialogRef.close(this.submit(addTo));
    }

    /** Delete the schedule. */
    remove(): void {
        this.dialogRef.close(this.delete());
    }

    public confirm(): void {}

    generateHolidayPattern() {
        const fc = this.form.controls;
        if (fc.type.value !== 'holiday') {
            return null;
        }
        let date;
        let month;
        let weekday;
        if (fc.repeat.value === 'weekly') {
            date = month = '*';
            weekday = fc.repeatWeekdays.value;
        } else if (fc.repeat.value === 'monthly') {
            month = '*';
            if (fc.repeatMonthType.value === 'date') {
                date = fc.repeatMonthDate.value;
                weekday = '*';
            } else if (fc.repeatMonthType.value === 'weekday') {
                date = '*';
                weekday =
                    fc.repeatMonthWeekday.value +
                    (fc.repeatMonthWeekdayOccurrence.value !== 'L' ? '#' : '') +
                    fc.repeatMonthWeekdayOccurrence.value;
            }
        } else if (fc.repeat.value === 'yearly') {
            month = fc.repeatYearMonth.value;
            if (fc.repeatYearType.value === 'date') {
                date = fc.repeatYearDate.value;
                weekday = '*';
            } else if (fc.repeatYearType.value === 'weekday') {
                date = '*';
                weekday =
                    fc.repeatYearWeekday.value +
                    (fc.repeatYearWeekdayOccurrence.value !== 'L' ? '#' : '') +
                    fc.repeatYearWeekdayOccurrence.value;
            }
        }
        const smh = this.oldHoliday ? this.oldHoliday.split(' ').slice(0, 3) : ['0', '0', '0'];
        const newPattern = [...smh, date, month, weekday].join(' ');
        return newPattern;
    }

    drop(event: CdkDragDrop<string[]>) {
        moveItemInArray(this.events, event.previousIndex, event.currentIndex);
    }

    addNewEvent(nav: any) {
        // A fresh group, not resetEventFormField(): that leaves the previous event's
        // id in place, so two consecutive adds would produce duplicate ids and the
        // id lookups in editEvent/commitOpenEventPane would resolve to the wrong row.
        this.eventForm = this.createEventFormGroup(null);
        this.isNewEvent = true;
        this.dialogTitle = 'Add';
        nav.open();
    }

    eventClick(event, nav: any): void {
        this.isNewEvent = false;
        this.dialogTitle = 'Edit';
        nav.open();
        this.eventForm = this.createEventFormGroup(event);
    }

    closeSlider(nav: any) {
        if (nav.opened) {
            nav.close();
        }
    }

    createEventFormGroup(data: any) {
        return this.formBuilder.group({
            id: [data ? data.id : this.getRandomID()],
            value: [data ? data.value : '', Validators.required],
            time: [this.toTimeValue(data ? data.hour : 0, data ? data.minute : 0), Validators.required],
        });
    }

    /**
     * The event model stores { hour, minute } as strings; NgbTimepicker binds
     * to an NgbTimeStruct of numbers. Seconds are unused by the schedule.
     */
    onTimeInputMouseDown(event: MouseEvent): void {
        const target = event.target;
        this.timeInputPendingSelect =
            target instanceof HTMLInputElement && target !== document.activeElement ? target : null;
    }

    onTimeInputClick(event: MouseEvent): void {
        const input = this.timeInputPendingSelect;
        this.timeInputPendingSelect = null;
        // Leave a drag-selection made by the focusing click alone.
        if (input && event.target === input && input.selectionStart === input.selectionEnd) {
            input.select();
        }
    }

    /** Display an event's stored 24-hour { hour, minute } as 12-hour time, e.g. "2:00 PM". */
    formatEventTime(hour: any, minute: any): string {
        const h = parseInt(hour, 10) || 0;
        const m = parseInt(minute, 10) || 0;
        const h12 = h % 12 === 0 ? 12 : h % 12;
        return `${h12}:${m.toString().padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
    }

    private toTimeValue(hour: any, minute: any): NgbTimeStruct {
        return { hour: parseInt(hour, 10) || 0, minute: parseInt(minute, 10) || 0, second: 0 };
    }

    /** Inverse of toTimeValue: back to the stored { hour, minute } shape. */
    private fromTimeValue(time: NgbTimeStruct): { hour: string; minute: string } {
        // NgbTimepicker emits null while the input is incomplete.
        if (!time || !Number.isFinite(time.hour) || !Number.isFinite(time.minute)) {
            return { hour: '0', minute: '00' };
        }
        return { hour: time.hour.toString(), minute: time.minute.toString().padStart(2, '0') };
    }

    /**
     * Build the persisted event. The form carries a `time` control that must not
     * reach the model, so the event is assembled explicitly rather than from
     * eventForm.value.
     */
    private buildEvent() {
        const { id, value, time } = this.eventForm.value as any;
        return { id, value, ...this.fromTimeValue(time) };
    }

    saveEvent(nav: any) {
        if (this.eventForm.valid) {
            this.events.push(this.buildEvent());
            this.resetEventFormField();
            nav.close();
        }
    }

    editEvent(nav: any) {
        if (this.eventForm.valid) {
            const i = this.events.findIndex((item) => item.id === this.eventForm.value.id);
            if (i > -1) {
                this.events[i] = this.buildEvent();
            }
            nav.close();
        }
    }

    deleteEvent(nav: any) {
        const i = this.events.map((item) => item.id).indexOf(this.eventForm.value.id);
        this.events.splice(i, 1);
        nav.close();
    }

    resetEventFormField() {
        this.eventForm.controls.value.reset();
        this.eventForm.controls.time.setValue(this.toTimeValue(0, 0));
    }

    public getRandomID(): string {
        const S4 = () => {
            return (((1 + Math.random()) * 0x10000) | 0).toString(16).substring(1);
        };
        return S4() + S4();
    }

    private sortChronologically(scheduleArray) {
        return scheduleArray.sort((a, b) => {
            const hour = a.hour - b.hour;
            if (hour === 0) {
                return a.minute - b.minute;
            }
            return hour;
        });
    }

    private isWeeklyPattern(pattern) {
        /* Weekly expression e.g. 0 0 0 * * 0 */
        return /([\*\d-,]+\s+){3}(\*\s+){2}([\d-,]+)$/.test(pattern);
    }

    private isMonthlyDatePattern(pattern) {
        /* Monthly date expression e.g. 0 0 0 15 * */
        return /([\*\d-,]+\s+){3}([\d-,]+|L)(\s+\*){2}$/.test(pattern);
    }

    private isMonthlyWeekdayPattern(pattern) {
        /* Monthly weekday expression e.g. 0 0 0 * * 0#1 */
        return /([\*\d-,]+\s+){3}(\*\s+){2}[\d-,]+(#\d|L)$/.test(pattern);
    }

    private isYearlyDatePattern(pattern) {
        /* Yearly date expression e.g. 0 0 0 25 12 * */
        return /([\*\d-,]+\s+){3}([\d-,]+|L)\s+[\d-,]+\s+\*$/.test(pattern);
    }

    private isYearlyWeekdayPattern(pattern) {
        /* Yearly weekday expression e.g. 0 0 0 * 11 4#4 */
        return /([\*\d-,]+\s+){3}\*\s+[\d-,]+\s+[\d-,]+(#\d|L)$/.test(pattern);
    }

    onTypeChange() {
        for (const key in this.form.controls) {
            this.form.get(key).clearValidators();
            this.form.get(key).updateValueAndValidity({ onlySelf: true });
        }
    }
}
