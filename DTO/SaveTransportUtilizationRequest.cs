using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Http;

namespace CHTManagement.DTOs
{
    public class SaveTransportUtilizationRequest
    {
        [Required]
        public DateTime? TransportReceivedDateTime { get; set; }

        [MaxLength(100)]
        public string? TransportReceivedNumber { get; set; }

        [Required, MaxLength(250)]
        public string? JourneyFrom { get; set; }

        [Required, MaxLength(250)]
        public string? JourneyTo { get; set; }

        [Required]
        public string? StoresPersonnelLoadedDetails { get; set; }

        // Optional scanned document/photo uploads. Each file is validated by signature on the server.
        public IFormFile? LoadedTallySheetFile { get; set; }
        public IFormFile? RTVoucherFile { get; set; }

        [Required]
        public DateTime? TransportLeftDepotDateTime { get; set; }

        [Required, MaxLength(100)]
        public string? UtilizingUnitStation { get; set; }

        [Required, MaxLength(200)]
        public string? UtilizingOfficerRankNameDesignation { get; set; }

        [Required]
        public DateTime? UtilizingOfficerDate { get; set; }

        [Required, MaxLength(150)]
        public string? LoadingSupervisedBy { get; set; }

        public bool DriverSignatureObtained { get; set; }
    }
}
