/* ==========================================================================
   EduPulse — Reports Page Controller
   Flask + MySQL Persistent Report Management

   Features:
   - Course-aware report generation
   - Date-aware report generation
   - Up to 500 engagement records
   - Engagement filtering using recorded_at
   - Session filtering using started_at / created_at
   - Persistent MySQL report storage
   - Report preview
   - CSV export
   - Saved report viewing and deletion

   Missing scores remain NULL and are displayed as "—".
   Attention indicators are estimates, not verified measurements.
   ========================================================================== */

document.addEventListener('DOMContentLoaded', async function () {

    const App = window.EduPulseApp;
    const API = window.EduPulseAPI;

    if (!App || !API) {
        console.error('EduPulse App or API is not loaded.');
        return;
    }

    App.initShell('reports');

    const user = await App.requireAuth();
    if (!user) return;

    // HTML ELEMENTS

    const repCourseSelect = document.getElementById('repCourse');
    const filterCat = document.getElementById('repFilterCat');
    const tableBody = document.getElementById('reportsTableBody');
    const builderForm = document.getElementById('reportBuilderForm');
    const previewModal = document.getElementById('reportPreviewModal');

    const previewTitle = document.getElementById('previewRepTitle');
    const previewMeta = document.getElementById('previewRepMeta');
    const previewBody = document.getElementById('previewRepBody');

    const closePreviewBtn = document.getElementById('closePreviewModal');
    const downloadCsvBtn = document.getElementById('previewDownloadCsv');
    const previewPrintBtn = document.getElementById('previewPrintBtn');
    const printReportsBtn = document.getElementById('printReportsBtn');

    if (
        !repCourseSelect ||
        !filterCat ||
        !tableBody ||
        !builderForm ||
        !previewModal
    ) {
        console.error('Required Reports page elements are missing.');
        return;
    }

    // DATA STORAGE

    let students = [];
    let classrooms = [];
    let sessions = [];
    let engagementRecords = [];
    let reports = [];

    let currentReport = null;

    // GENERAL HELPERS

    function extractArray(result, keys) {

        if (Array.isArray(result)) return result;

        if (!result || typeof result !== 'object') return [];

        for (const key of keys) {
            if (Array.isArray(result[key])) {
                return result[key];
            }
        }

        return [];
    }

    function parseReportData(value) {

        if (typeof value === 'string') {
            try {
                return JSON.parse(value);
            } catch (error) {
                console.error('Report data parsing failed:', error);
                return {};
            }
        }

        return value && typeof value === 'object' ? value : {};
    }

    function escapeHTML(value) {

        return String(value == null ? '' : value)
            .replace(/[&<>"']/g, function (char) {

                const entities = {
                    '&': '&amp;',
                    '<': '&lt;',
                    '>': '&gt;',
                    '"': '&quot;',
                    "'": '&#39;'
                };

                return entities[char];
            });
    }

    function showMessage(message, type) {

        if (typeof App.showToast === 'function') {
            App.showToast(message, type || 'info');
        } else {
            alert(message);
        }
    }

    function getReportTitle(report) {
        return report.report_title || report.title || 'Untitled Report';
    }

    function getReportCode(report) {
        return report.report_code || report.code || '';
    }

    // NULL-SAFE NUMBER CONVERSION

    function numericValue(value) {

        if (
            value === null ||
            value === undefined ||
            value === ''
        ) {
            return null;
        }

        const number = Number(value);

        return Number.isFinite(number) ? number : null;
    }

    function formatMetric(value, decimals = 2) {

        const number = numericValue(value);

        return number === null
            ? '—'
            : number.toFixed(decimals);
    }

    function getReportMetric(report) {
        return formatMetric(report.aggregate_metric);
    }

    function getClassroomId(item) {

        const value =
            item.classroom_id ??
            item.classroomId ??
            item.room_id;

        return value == null ? null : Number(value);
    }

    function getSessionId(item) {

        const value =
            item.session_id ??
            item.monitoring_session_id;

        return value == null ? null : Number(value);
    }

    function getSessionPrimaryId(session) {

        const value = session.id ?? session.session_id;

        return value == null ? null : Number(value);
    }

    function getCourseName(classroom) {

        return classroom.course_name ||
            classroom.name ||
            classroom.course_code ||
            'Unnamed Classroom';
    }

    function parseDate(value) {

        if (!value) return null;

        const date = new Date(value);

        return Number.isNaN(date.getTime()) ? null : date;
    }

    // SESSION DATE

    function getSessionDate(session) {

        return parseDate(
            session.started_at ||
            session.created_at ||
            session.session_date ||
            session.date ||
            session.start_time
        );
    }

    // ENGAGEMENT RECORD DATE

    function getRecordDate(record) {

        return parseDate(
            record.recorded_at ||
            record.created_at
        );
    }

    // NULL-SAFE AVERAGE CALCULATION

    function getAverage(records, field) {

        const validValues = records
            .map(function (record) {
                return numericValue(record[field]);
            })
            .filter(function (value) {
                return value !== null;
            });

        // No numeric measurements means no average.
        if (validValues.length === 0) {
            return null;
        }

        const total = validValues.reduce(function (sum, value) {
            return sum + value;
        }, 0);

        return Number(
            (total / validValues.length).toFixed(2)
        );
    }

    // DATE FILTERING

    function getDateBounds(range) {

        const now = new Date();

        const end = new Date(now);
        end.setHours(23, 59, 59, 999);

        let start = new Date(now);

        if (range === 'Last 7 Days') {

            start.setDate(start.getDate() - 6);
            start.setHours(0, 0, 0, 0);

        } else if (range === 'Last 30 Days') {

            start.setDate(start.getDate() - 29);
            start.setHours(0, 0, 0, 0);

        } else if (range === 'Fall Semester 2026') {

            start = new Date(2026, 8, 1, 0, 0, 0, 0);

            end.setTime(
                new Date(2026, 11, 31, 23, 59, 59, 999).getTime()
            );
        }

        return { start, end };
    }

    function isWithinDateRange(date, bounds) {

        if (!date) return false;

        return date >= bounds.start &&
            date <= bounds.end;
    }

    // LOAD DATA

    async function loadData() {

        try {

            const results = await Promise.all([

                API.listStudents(),
                API.listClassrooms(),
                API.listSessions(),

                API.listEngagementRecords({
                    limit: 500
                })

            ]);

            students = extractArray(results[0], [
                'students', 'data', 'items'
            ]);

            classrooms = extractArray(results[1], [
                'classrooms', 'data', 'items'
            ]);

            sessions = extractArray(results[2], [
                'sessions', 'data', 'items'
            ]);

            engagementRecords = extractArray(results[3], [
                'records',
                'engagement_records',
                'engagement',
                'data',
                'items'
            ]);

            console.log('EduPulse Reports data loaded:', {
                students: students.length,
                classrooms: classrooms.length,
                sessions: sessions.length,
                engagementRecords: engagementRecords.length
            });

            if (engagementRecords.length === 500) {
                console.warn(
                    'The report loaded 500 records. ' +
                    'Additional records may exist.'
                );
            }

            populateCourses();

            await loadSavedReports();

        } catch (error) {

            console.error('Unable to load report data:', error);

            showMessage(
                'Unable to load report data. Check the backend server.',
                'error'
            );
        }
    }

    // COURSE DROPDOWN

    function populateCourses() {

        repCourseSelect.innerHTML =
            '<option value="all">All Courses</option>';

        classrooms.forEach(function (classroom) {

            const option = document.createElement('option');

            option.value = String(classroom.id);

            option.textContent =
                getCourseName(classroom) +
                (
                    classroom.course_code
                        ? ' (' + classroom.course_code + ')'
                        : ''
                );

            repCourseSelect.appendChild(option);
        });
    }

    // FILTER REPORT DATA

    function filterReportData(courseId, dateRange) {

        const selectedClassroom = courseId === 'all'
            ? null
            : classrooms.find(function (classroom) {
                return String(classroom.id) === String(courseId);
            });

        if (courseId !== 'all' && !selectedClassroom) {
            throw new Error('Selected classroom could not be found.');
        }

        const bounds = getDateBounds(dateRange);

        const classroomSessions = sessions.filter(function (session) {

            if (!selectedClassroom) return true;

            return getClassroomId(session) ===
                Number(selectedClassroom.id);
        });

        const classroomSessionIds = new Set(

            classroomSessions
                .map(getSessionPrimaryId)
                .filter(function (id) {
                    return id !== null;
                })

        );

        const filteredSessions = classroomSessions.filter(function (session) {

            return isWithinDateRange(
                getSessionDate(session),
                bounds
            );
        });

        const filteredRecords = engagementRecords.filter(function (record) {

            const sessionId = getSessionId(record);

            if (sessionId === null) return false;

            if (!classroomSessionIds.has(sessionId)) return false;

            return isWithinDateRange(
                getRecordDate(record),
                bounds
            );
        });

        const filteredStudents = selectedClassroom

            ? students.filter(function (student) {
                return getClassroomId(student) ===
                    Number(selectedClassroom.id);
            })

            : students;

        return {
            classroom: selectedClassroom,
            students: filteredStudents,
            sessions: filteredSessions,
            records: filteredRecords
        };
    }

    // LOAD SAVED REPORTS

    async function loadSavedReports() {

        try {

            const result = await API.listReports();

            reports = extractArray(result, [
                'reports', 'data', 'items'
            ]);

            renderReportsTable();

        } catch (error) {

            console.error('Unable to load saved reports:', error);

            reports = [];

            renderReportsTable();
        }
    }

    // REPORT TABLE

    function renderReportsTable() {

        const selectedCategory = filterCat.value || 'all';

        const filteredReports = reports.filter(function (report) {

            if (selectedCategory === 'all') return true;

            return String(report.report_type || '').toLowerCase() ===
                selectedCategory.toLowerCase();
        });

        if (filteredReports.length === 0) {

            tableBody.innerHTML =
                '<tr><td colspan="6" class="text-center">' +
                'No reports available.' +
                '</td></tr>';

            return;
        }

        tableBody.innerHTML = '';

        filteredReports.forEach(function (report) {

            const row = document.createElement('tr');

            row.innerHTML =

                '<td>' +
                escapeHTML(getReportCode(report)) +
                '</td>' +

                '<td>' +
                escapeHTML(getReportTitle(report)) +
                '</td>' +

                '<td>' +
                escapeHTML(report.report_type || 'General') +
                '</td>' +

                '<td>' +
                escapeHTML(report.course_scope || 'All Courses') +
                '</td>' +

                '<td>' +
                escapeHTML(getReportMetric(report)) +
                '</td>' +

                '<td>' +

                '<button type="button" class="btn-view-report" data-id="' +
                Number(report.id) +
                '">View</button> ' +

                '<button type="button" class="btn-delete-report" data-id="' +
                Number(report.id) +
                '">Delete</button>' +

                '</td>';

            tableBody.appendChild(row);
        });
    }

    // GENERATE REPORT

    async function generateReport(event) {

        event.preventDefault();

        const templateElement =
            document.getElementById('repTemplate');

        const dateElement =
            document.getElementById('repDateRange');

        const reportType = templateElement
            ? templateElement.value
            : 'General';

        const dateRange = dateElement
            ? dateElement.value
            : 'Last 7 Days';

        const selectedCourse =
            repCourseSelect.value || 'all';

        try {

            const filtered = filterReportData(
                selectedCourse,
                dateRange
            );

            const averageAttention = getAverage(
                filtered.records,
                'attention_score'
            );

            const averageParticipation = getAverage(
                filtered.records,
                'participation_score'
            );

            const courseName = filtered.classroom
                ? getCourseName(filtered.classroom)
                : 'All Courses';

            const reportCode = 'EDU-' + Date.now();

            const reportTitle =
                reportType + ' Report - ' + courseName;

            const reportData = {

                report_title: reportTitle,

                report_type: reportType,

                course_scope: courseName,

                course_id: filtered.classroom
                    ? filtered.classroom.id
                    : null,

                date_range: dateRange,

                total_students: filtered.students.length,

                total_sessions: filtered.sessions.length,

                total_engagement_records: filtered.records.length,

                average_engagement_score: averageAttention,

                average_attention_score: averageAttention,

                average_participation_score: averageParticipation,

                attention_indicator_type:
                    'Stored estimated indicator',

                participation_indicator_type:
                    'Stored participation indicator'
            };

            const payload = {

                report_code: reportCode,

                report_title: reportTitle,

                report_type: reportType,

                course_scope: courseName,

                date_range: dateRange,

                // NULL is preserved when no numeric scores exist.
                aggregate_metric: averageAttention,

                report_data: reportData
            };

            console.log('Generated report summary:', {
                course: courseName,
                dateRange: dateRange,
                students: filtered.students.length,
                sessions: filtered.sessions.length,
                records: filtered.records.length,
                averageAttention: averageAttention,
                averageParticipation: averageParticipation
            });

            const result = await API.saveReport(payload);

            if (result && result.error) {
                throw new Error(result.message || result.error);
            }

            showMessage(
                'Report generated and saved successfully!',
                'success'
            );

            currentReport = payload;

            openPreview(payload);

            await loadSavedReports();

        } catch (error) {

            console.error('Report generation failed:', error);

            showMessage(
                error.message || 'Unable to generate report.',
                'error'
            );
        }
    }

    // REPORT PREVIEW

    function openPreview(report) {

        currentReport = report;

        const data = parseReportData(report.report_data);

        if (previewTitle) {
            previewTitle.textContent = getReportTitle(report);
        }

        if (previewMeta) {
            previewMeta.textContent =
                'Report Code: ' + getReportCode(report);
        }

        if (!previewBody) return;

        const attention = formatMetric(
            data.average_attention_score
        );

        const participation = formatMetric(
            data.average_participation_score
        );

        previewBody.innerHTML =

            '<p><strong>Report Type:</strong> ' +
            escapeHTML(report.report_type || 'General') +
            '</p>' +

            '<p><strong>Course:</strong> ' +
            escapeHTML(report.course_scope || 'All Courses') +
            '</p>' +

            '<p><strong>Date Range:</strong> ' +
            escapeHTML(report.date_range || 'All Time') +
            '</p>' +

            '<hr>' +

            '<h3>Report Summary</h3>' +

            '<p>Total Students: ' +
            escapeHTML(data.total_students ?? 0) +
            '</p>' +

            '<p>Total Sessions: ' +
            escapeHTML(data.total_sessions ?? 0) +
            '</p>' +

            '<p>Total Engagement Records: ' +
            escapeHTML(data.total_engagement_records ?? 0) +
            '</p>' +

            '<p>Average Stored Attention Indicator: ' +
            escapeHTML(attention) +
            (attention === '—' ? '' : '%') +
            '</p>' +

            '<p>Average Participation Indicator: ' +
            escapeHTML(participation) +
            (participation === '—' ? '' : '%') +
            '</p>' +

            '<hr>' +

            '<p><small>' +
            'Note: Stored attention indicators are estimates and ' +
            'should not be interpreted as verified measurements ' +
            'of student attention, learning, or understanding.' +
            '</small></p>';

        previewModal.style.display = 'block';
    }

    // VIEW SAVED REPORT

    async function viewReport(reportId) {

        try {

            const result = await API.getReport(reportId);

            const report = result.report || result;

            report.report_data = parseReportData(
                report.report_data
            );

            openPreview(report);

        } catch (error) {

            console.error('Unable to open report:', error);

            showMessage(
                'Unable to open this report.',
                'error'
            );
        }
    }

    // DELETE REPORT

    async function deleteReport(reportId) {

        const confirmed = confirm(
            'Are you sure you want to delete this report?'
        );

        if (!confirmed) return;

        try {

            await API.deleteReport(reportId);

            showMessage(
                'Report deleted successfully.',
                'success'
            );

            await loadSavedReports();

        } catch (error) {

            console.error('Unable to delete report:', error);

            showMessage(
                'Unable to delete report.',
                'error'
            );
        }
    }

    // EXPORT CSV

    function exportReportCsv() {

        if (!currentReport) {

            showMessage(
                'Please generate or open a report first.',
                'warning'
            );

            return;
        }

        const data = parseReportData(
            currentReport.report_data
        );

        const rows = [

            ['Report Title', currentReport.report_title],

            ['Report Code', currentReport.report_code],

            ['Report Type', currentReport.report_type],

            ['Course', currentReport.course_scope],

            ['Date Range', currentReport.date_range],

            ['Total Students', data.total_students ?? 0],

            ['Total Sessions', data.total_sessions ?? 0],

            ['Total Engagement Records',
                data.total_engagement_records ?? 0],

            // Missing scores export as blank cells.
            ['Average Stored Attention Indicator',
                data.average_attention_score ?? ''],

            ['Average Participation Indicator',
                data.average_participation_score ?? ''],

            ['Attention Indicator Type',
                data.attention_indicator_type || 'Stored estimate']

        ];

        const csv = rows.map(function (row) {

            return row.map(function (value) {

                return '"' +
                    String(value == null ? '' : value)
                        .replace(/"/g, '""') +
                    '"';

            }).join(',');

        }).join('\r\n');

        const blob = new Blob(

            ['\uFEFF' + csv],

            {
                type: 'text/csv;charset=utf-8;'
            }

        );

        const url = URL.createObjectURL(blob);

        const link = document.createElement('a');

        link.href = url;

        link.download =
            (currentReport.report_code || 'edupulse-report') +
            '.csv';

        document.body.appendChild(link);

        link.click();

        document.body.removeChild(link);

        URL.revokeObjectURL(url);

        showMessage(
            'CSV report downloaded successfully!',
            'success'
        );
    }

    // EVENT LISTENERS

    builderForm.addEventListener(
        'submit',
        generateReport
    );

    filterCat.addEventListener(
        'change',
        renderReportsTable
    );

    tableBody.addEventListener('click', function (event) {

        const viewButton =
            event.target.closest('.btn-view-report');

        const deleteButton =
            event.target.closest('.btn-delete-report');

        if (viewButton) {
            viewReport(viewButton.dataset.id);
        }

        if (deleteButton) {
            deleteReport(deleteButton.dataset.id);
        }
    });

    if (closePreviewBtn) {

        closePreviewBtn.addEventListener('click', function () {
            previewModal.style.display = 'none';
        });
    }

    if (downloadCsvBtn) {

        downloadCsvBtn.addEventListener(
            'click',
            exportReportCsv
        );
    }

    if (previewPrintBtn) {

        previewPrintBtn.addEventListener('click', function () {
            window.print();
        });
    }

    if (printReportsBtn) {

        printReportsBtn.addEventListener('click', function () {
            window.print();
        });
    }

    // START APPLICATION

    await loadData();

});