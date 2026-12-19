using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CHTManagement.Migrations
{
    /// <inheritdoc />
    public partial class AddClerkMaster : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "Clerks",
                columns: table => new
                {
                    ClerkId = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    ClerkCode = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    ClerkName = table.Column<string>(type: "nvarchar(150)", maxLength: 150, nullable: false),
                    Email = table.Column<string>(type: "nvarchar(254)", maxLength: 254, nullable: false),
                    ContactNumber = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    SignatureData = table.Column<byte[]>(type: "varbinary(max)", nullable: false),
                    SignatureContentType = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false),
                    IsActive = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Clerks", x => x.ClerkId);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Clerks_ClerkCode",
                table: "Clerks",
                column: "ClerkCode",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Clerks_Email",
                table: "Clerks",
                column: "Email",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Clerks");
        }
    }
}
