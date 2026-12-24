package db

// O.N.G.E.K.I. tables and columns added in Diana (not in the ARTEMiS models).
func init() {
	addColumns("ongeki_profile_option",
		Column{Name: "fieldWall", Kind: KInt, Nullable: true, HasDefault: true, OnUpdateNow: false})
	addColumns("ongeki_profile_rating_log",
		Column{Name: "newHighestRating", Kind: KInt, Nullable: true, HasDefault: true, OnUpdateNow: false})
	register(&Table{
		Name: "cozynet_static_ongeki_interface",
		Columns: []Column{
			{Name: "id", Kind: KInt, Nullable: false, HasDefault: true, OnUpdateNow: false},
			{Name: "version", Kind: KInt, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "kind", Kind: KString, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "key", Kind: KString, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "imagePath", Kind: KString, Nullable: false, HasDefault: false, OnUpdateNow: false},
		},
		PK:      []string{"id"},
		Uniques: [][]string{{"version", "kind", "key"}},
	})
}

// addColumns adds columns to a table of tables_gen.go.
func addColumns(table string, columns ...Column) {
	t := T(table)
	t.Columns = append(t.Columns, columns...)
	register(t)
}
