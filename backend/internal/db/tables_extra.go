package db

// Tables added in Diana after the schemagen dump (not in the ARTEMiS models).
func init() {
	register(&Table{
		Name: "chuni_item_login_challenge",
		Columns: []Column{
			{Name: "id", Kind: KInt, Nullable: false, HasDefault: true, OnUpdateNow: false},
			{Name: "user", Kind: KInt, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "version", Kind: KInt, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "challengeId", Kind: KInt, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "status", Kind: KInt, Nullable: true, HasDefault: false, OnUpdateNow: false},
			{Name: "exLoopCount", Kind: KInt, Nullable: true, HasDefault: false, OnUpdateNow: false},
			{Name: "count", Kind: KInt, Nullable: true, HasDefault: false, OnUpdateNow: false},
			{Name: "lastUpdateDate", Kind: KString, Nullable: true, HasDefault: false, OnUpdateNow: false},
			{Name: "isValid", Kind: KBool, Nullable: true, HasDefault: false, OnUpdateNow: false},
		},
		PK:      []string{"id"},
		Uniques: [][]string{{"user", "version", "challengeId"}},
	})
	register(&Table{
		Name: "cozynet_static_chuni_interface",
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
