using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// AWK-127: a contact's External ID is unique within their External Customer ID, since lead systems number people
    /// per customer; a contact without a customer number is one more key, not a wildcard.
    /// </summary>
    public partial class ContactKeyWithinCustomer : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_contact_tenant_id_external_id",
                table: "contact");

            migrationBuilder.CreateIndex(
                name: "IX_contact_tenant_id_customer_id_external_id",
                table: "contact",
                columns: new[] { "tenant_id", "customer_id", "external_id" },
                unique: true,
                filter: "external_id IS NOT NULL")
                .Annotation("Npgsql:NullsDistinct", false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_contact_tenant_id_customer_id_external_id",
                table: "contact");

            migrationBuilder.CreateIndex(
                name: "IX_contact_tenant_id_external_id",
                table: "contact",
                columns: new[] { "tenant_id", "external_id" },
                unique: true,
                filter: "external_id IS NOT NULL");
        }
    }
}
