using System.ComponentModel.DataAnnotations;
namespace CHTManagement.DTO;
public class SaveClerkRequest
{
    [Required, StringLength(50)] public string ClerkCode { get; set; } = "";
    [Required, StringLength(150)] public string ClerkName { get; set; } = "";
    [Required, EmailAddress, StringLength(254)] public string Email { get; set; } = "";
    [Required, RegularExpression(@"^\+?[0-9]{10,15}$")] public string ContactNumber { get; set; } = "";
    public IFormFile? Signature { get; set; }
    public bool IsActive { get; set; } = true;
}
