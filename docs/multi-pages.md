# unified-red Multi Pages

Multi Pages are pseudo-pages used to simplify creating pages with identical groups, tabs, and widgets across multiple building automation devices. In building automation systems, it is very common to use the same HMI graphic across multiple devices of the same type, e.g. VAV controllers. Instead of building an individual page for each device, simply make the page a **Multi Page** and provide it with instance information to map incoming messages to their corresponding widgets.

A Multi Page requires:
 - **Instance Name Expression** - must include {name} (or the older {x}).
 - **Instances** - one row per instance or range of instances in the instance table (below), where **names** refer to the displayed name or perhaps equipment tag and **variables** are the parts of the message topic that identify the instance, such as a device ID, device address, or array index.

&nbsp;  
## Instance Table

Multi Pages and Inherited Pages (that reference a Multi Page) define their instances in a table. The table replaces the separate *Instance Names* and *Instance Parameters* lists, which had to be kept the same length by hand.

### Variables
Variable names come from the **topic patterns** of the widgets on the page (or, for an Inherited Page, on the referenced template pages). For each variable, choose where its value is set:

| Where | Use it for | Example |
| ----- | ---------- | ------- |
| **Whole page** | A value that is the same for every instance | `sid = 2v29n17` |
| **Per group** | Values that change together, entered once per group | group `WS0`: `ws = 0`, `index = 199` |
| **Per row** | Values that differ for each instance | `x = 1...6` |

Changing where a variable is set carries its existing values over. A variable that no widget pattern uses is flagged and can be removed.

### Rows
Each row has **Names**, one column per row variable, a **Group** (when any variable is set per group) and, on Inherited Pages, a **Template**. One row can stand for many instances. Every cell takes:

- a single value: `28`
- a list: `4,8,7`
- a range, counting the last number up: `1.3.1...1.3.6` (zero padding is kept: `VAV-08...VAV-10`)
- a mix: `1.3.1...1.3.6,1.3.6A,1.3.7...1.3.20`

A single value applies to every instance in the row. Every cell in a row must expand to the same number of entries. Open a row (▸) to see each instance and its values; click an instance to see the topics it listens to. Tip: give one-off instances (like `1.3.6A`) their own row; it can't be misaligned.

The older numeric range form `1-5` is still accepted. Use `...` for everything else: names often contain hyphens.

### Templates per row (Inherited Pages)
Each row picks the Multi Page it inherits its groups, tabs and widgets from (blank = the page's Referenced Page). VAVs with reheat and cooling-only VAVs can share one page instead of being split into one page per run of the same type.

### Instance Name Expression
Use `{name}` where each instance name goes, e.g. `VAV-{name}`. The older `{x}` still works.

### Checks
Problems are listed above the table and on each row: a range with the wrong count, a row without a group, a variable that is not set, two instances with the same name, or two instances with the same values (they would share widget IDs). **Rows with problems are left out until fixed**, so a half-finished row never receives messages. On these pages an unset variable is never treated as a wildcard.

### Topic tester
Paste a topic from MQTT to see what each variable captured and which instance it routes to, or why nothing matched ("matched the pattern, but no instance has these values").

### Paste from spreadsheet / Import rows from page
*Paste from spreadsheet* adds rows from tab-separated cells copied from Excel or Google Sheets, in the column order shown. *Import rows from page* copies the instances of other Multi Pages into the table (on an Inherited Page each imported page's template becomes the rows' template), which is how several split pages are merged into one. Delete the old pages yourself once the new one works.

### Discover
*Discover* uses the messages that already reach the page's widgets since the last deploy; it does not subscribe to anything new.

- **Not configured**: value sets that matched a topic pattern but no instance. They are grouped into suggested rows (placed in the matching group). Give a row its names (and template), tick it and add it. A **close match** is a silent instance that differs from incoming messages only in its group values; when the row holds just that instance, one click moves it to the right group.
- **Receiving**: instances with messages within the *Silent after* threshold, with message count, rate and last seen.
- **Silent**: instances with nothing within the threshold, split into *never received since deploy* (usually a wrong value in the row) and *stopped receiving* (usually the device or network). Mark devices that only send on change as *expected to be quiet*.

Discovery keeps up to 500 unmatched value sets per page and starts again with each deploy.

### Compatibility
The table is saved with the page (`multi`), together with the older `expression` and `instances` the runtime reads. Opening an existing page converts it into the table, suggesting where each variable is set: the same value everywhere becomes a whole-page value, values that always change together become groups, and consecutive instances in one group become range rows. **Instance IDs do not change**, so saved widget state carries over.

&nbsp;  
## Reference: names and parameters

The sections below describe how names and parameters map onto topics. The instance table builds the same names and parameters for you.

&nbsp;  
## Page Type Property:
When the Page Type property on a page (ur_page node) is set to **Multi Page**, the page will be interpreted as a placeholder within the Unified-RED menu system and not rendered. Instead, multiple instances of the page will be displayed based on the instance expression(s) provided.

&nbsp;  
## Instance Expressions Property:
The Instance Expression property is set on a page (ur_page node) and consists of two parts: Instance Name and Instance Parameters. 
- **Instance Name** represents the display name of the page. 
- **Instance Parameter** represents one or more identifiers to which the Instance Name should be paired to. These identifiers are used as topic substitution variables. Instance Parameters are expressed as variable-value pairs where a value is a single, range, or comma-separated list of identifiers.

For example, consider the following:
- **Instance Name Expression**: VAV1-{x}
- **Instance Names**: 1,2,3
- **Instance Parameters**: address=4,8,7

Would create three pages - VAV1-1, VAV1-2, VAV1-3 - that reference addresses 4, 8, and 7 respectively.

Instance Names and Parameters can include single values, ranges, or comma-separated list. For example:
| Instance Name  | Instance Parameters                           |
| -------------- | --------------------------------------------- |
| 1              | ws = 1 and index = 200                        |
| 1-5            | w = 8,9,11,12,14A and i = 207,208,210,211,213 |
| 1,12A,3        | x = 9-11 and y = 208-210                      |
| 1-5            | x1 = 1-5 and x2 = 200-204                     |

&nbsp;  
## Topic Patterns:
Topic Patterns are used to filter incoming messages based on the topic and are required if this node is a member of a Multi Page. The pattern must include at least one Instance Parameter in braces, e.g. `{x}`. Optionally, the pattern may include `*` as wildcards to represent 0 or more characters in the topic. For example, `*/nvoSpaceTemp{x}/*`.

To illustrate how parameters are substituted in a message topic, consider an air handler Multi Page for AHU-1, 2, and 3 where topics for each air handler are:

| Point Description | Topic |
| ----------------- | ----- |
| AHU-1 Unit Status | glp/0/17qdcee/fb/dev/lon/siot-1/if/Web Server/**0**/nvoStatus_**199** |
| AHU-2 Unit Status | glp/0/17qdcee/fb/dev/lon/siot-1/if/Web Server/**1**/nvoStatus_**200** |
| AHU-3 Unit Status | glp/0/17qdcee/fb/dev/lon/siot-1/if/Web Server/**2**/nvoStatus_**201** |

&nbsp;  
Use the the following topic pattern:

&nbsp; &nbsp; &nbsp; &nbsp; glp/0/17qdcee/fb/dev/lon/siot-1/if/Web Server/**{ws}**/nvoStatus_**{index}**

such that **{ws}** and **{index}** are topic substitution variables defined as instance parameters:

| Instance Name | Instance Parameters |
| ------------- | ------------------- |
| 1-3           | ws = 0-2 and index = 199-201 |
| 1,2,3         | ws = 0,1,2 and index = 199,200,201 |

Note: Only one expression is needed. Both are shown to illustrate the various ways instance names and instance parameters can be expressed.
